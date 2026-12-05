import { NextRequest, NextResponse } from "next/server";
import { getActorFromAuthHeader } from "@/lib/admin-api-auth";
import { getSupabaseAdmin } from "@/lib/supabase-admin";
import { AGENT_PAYOUT_ROLES, MAX_AGENT_COMMISSION_RATE_LAK, agentPayoutError } from "@/lib/agent-sales";

const headers = { "Cache-Control": "private, no-store" };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const fail = (error: string, status: number) => NextResponse.json({ error }, { status, headers });

// Commission per paid shirt. agentId null changes the default; rateLak null
// clears an agent's own rate. Unsettled orders are re-priced in the same call.
export async function PATCH(req: NextRequest) {
  const actor = await getActorFromAuthHeader(req.headers.get("authorization"), [...AGENT_PAYOUT_ROLES]);
  if (!actor) return fail("ບໍ່ມີສິດແກ້ຄ່າຄອມ", 403);
  const db = getSupabaseAdmin();
  if (!db) return fail("missing_server_env", 500);
  const body = await req.json().catch(() => null) as { agentId?: unknown; rateLak?: unknown } | null;
  const agentId = body?.agentId == null ? null : String(body.agentId);
  if (agentId !== null && !UUID.test(agentId)) return fail("ບໍ່ພົບຕົວແທນ", 400);
  const rateLak = body?.rateLak == null ? null : Number(body.rateLak);
  if (rateLak === null ? agentId === null : !Number.isInteger(rateLak) || rateLak < 0 || rateLak > MAX_AGENT_COMMISSION_RATE_LAK) {
    return fail("ຄ່າຄອມຕໍ່ຜືນບໍ່ຖືກຕ້ອງ", 400);
  }
  const { data, error } = await db.rpc("set_agent_commission_rate_value", { p_agent_id: agentId, p_rate_lak: rateLak, p_actor_id: actor.profileId });
  if (error) {
    const status = /invalid_rate|invalid_agent/.test(error.message) ? 400 : /payout_forbidden/.test(error.message) ? 403 : 500;
    return fail(agentPayoutError(error.message), status);
  }
  return NextResponse.json({ repricedOrders: Number(data) || 0 }, { headers });
}
