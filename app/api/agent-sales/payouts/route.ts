import { NextRequest, NextResponse } from "next/server";
import { getActorFromAuthHeader, type AdminActor } from "@/lib/admin-api-auth";
import { getSupabaseAdmin } from "@/lib/supabase-admin";
import {
  AGENT_PAYOUT_ROLES,
  agentPayoutError,
  type AgentCommissionBalance,
  type AgentCommissionPayout,
} from "@/lib/agent-sales";

const headers = { "Cache-Control": "private, no-store" };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_MIN_PAYOUT_LAK = 1_000_000_000;

const canSettle = (actor: AdminActor) => (AGENT_PAYOUT_ROLES as readonly string[]).includes(actor.role);
const fail = (error: string, status: number) => NextResponse.json({ error }, { status, headers });

// Balances, minimum payout and payout history. Agents only ever see their own.
export async function GET(req: NextRequest) {
  const actor = await getActorFromAuthHeader(req.headers.get("authorization"), ["agent", "superadmin", "manager", "accountant"]);
  if (!actor) return fail("forbidden", 403);
  const db = getSupabaseAdmin();
  if (!db) return fail("missing_server_env", 500);
  const requestedAgent = req.nextUrl.searchParams.get("agentId") || "";
  if (actor.role === "agent" && requestedAgent && requestedAgent !== actor.profileId) return fail("forbidden", 403);
  const agentId = actor.role === "agent" ? actor.profileId : requestedAgent;
  if (agentId && !UUID.test(agentId)) return fail("invalid_agent", 400);

  let payoutQuery = db.from("agent_commission_payouts").select("*").order("created_at", { ascending: false }).limit(100);
  if (agentId) payoutQuery = payoutQuery.eq("agent_user_id", agentId);
  let rateQuery = db.from("agent_commission_rates").select("agent_user_id,rate_lak");
  if (agentId) rateQuery = rateQuery.eq("agent_user_id", agentId);
  const [settings, balances, payouts, rates] = await Promise.all([
    db.from("agent_commission_settings").select("min_payout_lak,default_rate_lak").eq("id", true).maybeSingle(),
    db.rpc("agent_commission_balances", { p_agent_id: agentId || null }),
    payoutQuery,
    rateQuery,
  ]);
  const error = settings.error || balances.error || payouts.error || rates.error;
  if (error) return fail(agentPayoutError(error.message), 500);

  const payoutRows = (payouts.data || []) as AgentCommissionPayout[];
  // Names of the staff who settled, so the history shows who paid.
  const settlerIds = [...new Set(payoutRows.map((row) => row.created_by_user_id))];
  let settlers: Record<string, string> = {};
  if (settlerIds.length) {
    const result = await db.from("users").select("id,full_name").in("id", settlerIds);
    if (result.error) return fail(result.error.message, 500);
    settlers = Object.fromEntries((result.data || []).map((row) => [row.id, row.full_name]));
  }

  // Commission rates are internal: agents never receive them.
  const canViewRates = actor.role !== "agent";
  return NextResponse.json({
    minPayoutLak: Number(settings.data?.min_payout_lak ?? 0),
    defaultRateLak: canViewRates ? Number(settings.data?.default_rate_lak ?? 0) : 0,
    // Agents with their own rate; everyone else uses defaultRateLak.
    agentRates: canViewRates ? Object.fromEntries((rates.data || []).map((row) => [row.agent_user_id, Number(row.rate_lak)])) : {},
    canViewRates,
    balances: ((balances.data || []) as AgentCommissionBalance[]).map((row) => ({
      ...row,
      ready_lak: Number(row.ready_lak),
      waiting_lak: Number(row.waiting_lak),
    })),
    payouts: payoutRows.map((row) => ({ ...row, amount_lak: Number(row.amount_lak), min_payout_lak: Number(row.min_payout_lak), created_by_name: settlers[row.created_by_user_id] || "-" })),
    canSettle: canSettle(actor),
  }, { headers });
}

// Settle every ready, unsettled order of one agent.
export async function POST(req: NextRequest) {
  const actor = await getActorFromAuthHeader(req.headers.get("authorization"), [...AGENT_PAYOUT_ROLES]);
  if (!actor) return fail("ບໍ່ມີສິດຕັດຍອດຄ່າຄອມ", 403);
  const db = getSupabaseAdmin();
  if (!db) return fail("missing_server_env", 500);
  const body = await req.json().catch(() => null) as { agentId?: unknown; note?: unknown } | null;
  const agentId = typeof body?.agentId === "string" ? body.agentId : "";
  const note = typeof body?.note === "string" ? body.note.trim() : "";
  if (!UUID.test(agentId)) return fail("ບໍ່ພົບຕົວແທນ", 400);
  if (note.length > 500) return fail("ໝາຍເຫດຍາວເກີນ 500 ຕົວອັກສອນ", 400);
  const { data, error } = await db.rpc("settle_agent_commission", { p_agent_id: agentId, p_actor_id: actor.profileId, p_note: note || null });
  if (error) {
    const status = /below_minimum|nothing_to_settle|invalid_agent|note_too_long/.test(error.message) ? 400 : /payout_forbidden/.test(error.message) ? 403 : 500;
    return fail(agentPayoutError(error.message), status);
  }
  return NextResponse.json({ payoutId: data }, { headers });
}

// Change the minimum payout.
export async function PATCH(req: NextRequest) {
  const actor = await getActorFromAuthHeader(req.headers.get("authorization"), [...AGENT_PAYOUT_ROLES]);
  if (!actor) return fail("ບໍ່ມີສິດແກ້ຍອດຂັ້ນຕ່ຳ", 403);
  const db = getSupabaseAdmin();
  if (!db) return fail("missing_server_env", 500);
  const body = await req.json().catch(() => null) as { minPayoutLak?: unknown } | null;
  const value = Number(body?.minPayoutLak);
  if (!Number.isInteger(value) || value < 0 || value > MAX_MIN_PAYOUT_LAK) return fail("ຍອດຂັ້ນຕ່ຳບໍ່ຖືກຕ້ອງ", 400);
  const { error } = await db.from("agent_commission_settings")
    .upsert({ id: true, min_payout_lak: value, updated_at: new Date().toISOString(), updated_by_user_id: actor.profileId });
  if (error) return fail(agentPayoutError(error.message), 500);
  return NextResponse.json({ minPayoutLak: value }, { headers });
}
