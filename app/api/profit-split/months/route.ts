import { NextRequest, NextResponse } from "next/server";
import type { SupabaseClient } from "@supabase/supabase-js";
import { getActorFromAuthHeader } from "@/lib/admin-api-auth";
import { getSupabaseAdmin } from "@/lib/supabase-admin";
import { computeMonthNetProfit } from "@/lib/profit-split-server";
import {
  currentMonthKey,
  isMonthKey,
  profitSplitError,
  resolveMonthOutcome,
  shiftMonthKey,
  splitProfit,
  type DeficitChoice,
  type ProfitFund,
  type ProfitSplitSettings,
} from "@/lib/profit-split";

const headers = { "Cache-Control": "private, no-store" };
const MAX_ABS_PROFIT_LAK = 1_000_000_000_000;
const fail = (error: string, status: number) => NextResponse.json({ error }, { status, headers });
const statusOf = (message: string) => (/forbidden/.test(message) ? 403 : /month_|deficit_choice|lines_mismatch|invalid_|balance_negative|check constraint/.test(message) ? 400 : 500);

async function superadmin(req: NextRequest) {
  const actor = await getActorFromAuthHeader(req.headers.get("authorization"), ["superadmin"]);
  const db = getSupabaseAdmin();
  return { actor, db };
}

/** The latest split month and what it carries into the next one. */
async function latestMonth(db: SupabaseClient) {
  const { data, error } = await db.from("profit_split_months").select("month_key,carried_out_lak").order("month_key", { ascending: false }).limit(1).maybeSingle();
  if (error) throw new Error(error.message);
  return data ? { monthKey: String(data.month_key), carriedOutLak: Number(data.carried_out_lak) } : null;
}

/** Why `monthKey` cannot be split next, or null when it can. */
function monthBlocker(monthKey: string, latest: Awaited<ReturnType<typeof latestMonth>>) {
  if (monthKey > currentMonthKey()) return "month_in_future";
  if (latest && monthKey === latest.monthKey) return "month_exists";
  if (latest && monthKey !== shiftMonthKey(latest.monthKey, 1)) return "month_out_of_order";
  return null;
}

// Preview a month: its net profit from the ledgers and what it can split.
export async function GET(req: NextRequest) {
  const { actor, db } = await superadmin(req);
  if (!actor) return fail("forbidden", 403);
  if (!db) return fail("missing_server_env", 500);
  const monthKey = req.nextUrl.searchParams.get("month") || "";
  if (!isMonthKey(monthKey)) return fail("ເດືອນບໍ່ຖືກຕ້ອງ", 400);

  try {
    const latest = await latestMonth(db);
    const blocker = monthBlocker(monthKey, latest);
    if (blocker) return fail(profitSplitError(blocker), 400);
    const [{ breakdown, warnings }, salesClose, payrollMonth] = await Promise.all([
      computeMonthNetProfit(db, monthKey),
      db.from("monthly_closings").select("status").eq("month_key", monthKey).maybeSingle(),
      db.from("payroll_months").select("status").eq("month_key", monthKey).maybeSingle(),
    ]);
    return NextResponse.json({
      monthKey,
      breakdown,
      warnings,
      carriedInLak: latest?.carriedOutLak ?? 0,
      isCurrentMonth: monthKey === currentMonthKey(),
      // null when the table or row is missing: shown as "not closed".
      salesClosed: salesClose.error ? null : salesClose.data?.status === "closed",
      payrollClosed: payrollMonth.error ? null : payrollMonth.data?.status === "closed",
    }, { headers });
  } catch (error) {
    return fail(profitSplitError(error instanceof Error ? error.message : ""), 500);
  }
}

// Split a month into the funds.
export async function POST(req: NextRequest) {
  const { actor, db } = await superadmin(req);
  if (!actor) return fail("ສະເພາະ superadmin ເທົ່ານັ້ນ", 403);
  if (!db) return fail("missing_server_env", 500);

  const body = await req.json().catch(() => null) as Record<string, unknown> | null;
  const monthKey = body?.monthKey;
  const source = body?.source === "manual" ? "manual" : "auto";
  const manualReason = typeof body?.manualReason === "string" ? body.manualReason.trim() : "";
  const note = typeof body?.note === "string" ? body.note.trim() : "";
  const deficitChoice: DeficitChoice | null = body?.deficitChoice === "carry" || body?.deficitChoice === "skip" ? body.deficitChoice : null;
  if (!isMonthKey(monthKey)) return fail("ເດືອນບໍ່ຖືກຕ້ອງ", 400);
  if (note.length > 500 || manualReason.length > 500) return fail("ຂໍ້ຄວາມຍາວເກີນ 500 ຕົວອັກສອນ", 400);
  if (source === "manual" && !manualReason) return fail("ປ້ອນກຳໄລເອງ ຕ້ອງໃສ່ເຫດຜົນ", 400);
  const manualNet = Number(body?.netProfitLak);
  if (source === "manual" && (!Number.isSafeInteger(manualNet) || Math.abs(manualNet) > MAX_ABS_PROFIT_LAK)) return fail("ກຳໄລສຸດທິບໍ່ຖືກຕ້ອງ", 400);

  try {
    const latest = await latestMonth(db);
    const blocker = monthBlocker(monthKey, latest);
    if (blocker) return fail(profitSplitError(blocker), 400);

    const [{ breakdown }, funds, settings] = await Promise.all([
      computeMonthNetProfit(db, monthKey),
      db.from("profit_split_funds").select("id,name,percent,goal_lak,color,sort_order,is_active"),
      db.from("profit_split_settings").select("rounding_unit_lak,remainder_fund_id").eq("id", true).maybeSingle(),
    ]);
    if (funds.error || settings.error) return fail(profitSplitError((funds.error || settings.error)?.message), 500);

    // The ledgers' figure is always recomputed here; the client's preview is never trusted.
    const netProfitLak = source === "manual" ? manualNet : breakdown.net_profit_lak;
    const carriedInLak = latest?.carriedOutLak ?? 0;
    const outcome = resolveMonthOutcome(netProfitLak, carriedInLak, deficitChoice);
    if (!outcome) return fail(profitSplitError("deficit_choice_required"), 400);

    const fundRows = ((funds.data || []) as ProfitFund[]).map((fund) => ({ ...fund, percent: Number(fund.percent) }));
    const splitSettings: ProfitSplitSettings = {
      rounding_unit_lak: Number(settings.data?.rounding_unit_lak ?? 1000) as ProfitSplitSettings["rounding_unit_lak"],
      remainder_fund_id: settings.data?.remainder_fund_id ?? null,
    };
    const lines = splitProfit(outcome.allocatableLak, fundRows, splitSettings);

    const { error } = await db.rpc("save_profit_split_month", {
      p_actor_id: actor.profileId,
      p_month_key: monthKey,
      p_net_profit_lak: netProfitLak,
      p_source: source,
      p_manual_reason: source === "manual" ? manualReason : null,
      p_breakdown: breakdown,
      p_deficit_choice: deficitChoice,
      p_note: note || null,
      p_lines: lines,
    });
    if (error) return fail(profitSplitError(error.message), statusOf(error.message));
    return NextResponse.json({ ok: true, monthKey, outcome: outcome.outcome, lines }, { headers });
  } catch (error) {
    return fail(profitSplitError(error instanceof Error ? error.message : ""), 500);
  }
}

// Reopen (undo) the latest split month.
export async function DELETE(req: NextRequest) {
  const { actor, db } = await superadmin(req);
  if (!actor) return fail("ສະເພາະ superadmin ເທົ່ານັ້ນ", 403);
  if (!db) return fail("missing_server_env", 500);
  const monthKey = req.nextUrl.searchParams.get("month") || "";
  if (!isMonthKey(monthKey)) return fail("ເດືອນບໍ່ຖືກຕ້ອງ", 400);
  const { error } = await db.rpc("reopen_profit_split_month", { p_actor_id: actor.profileId, p_month_key: monthKey });
  if (error) return fail(profitSplitError(error.message), statusOf(error.message));
  return NextResponse.json({ ok: true }, { headers });
}
