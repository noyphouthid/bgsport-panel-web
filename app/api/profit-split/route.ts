import { NextRequest, NextResponse } from "next/server";
import { getActorFromAuthHeader } from "@/lib/admin-api-auth";
import { getSupabaseAdmin } from "@/lib/supabase-admin";
import {
  FUND_COLORS,
  ROUNDING_UNITS,
  profitSplitError,
  validateFunds,
  type FundBalance,
  type ProfitFund,
  type ProfitSplitMonth,
  type ProfitSplitSettings,
} from "@/lib/profit-split";

const headers = { "Cache-Control": "private, no-store" };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_GOAL_LAK = 1_000_000_000_000;
const fail = (error: string, status: number) => NextResponse.json({ error }, { status, headers });

type MonthRow = Omit<ProfitSplitMonth, "created_by_name" | "lines"> & { created_by_user_id: string };
type LineRow = {
  month_key: string; fund_id: string; fund_name: string; percent: number; amount_lak: number;
  transferred_at: string | null; transfer_ref: string | null; transfer_note: string | null; slip_path: string | null;
};

// Funds, settings and every split month with its lines.
export async function GET(req: NextRequest) {
  const actor = await getActorFromAuthHeader(req.headers.get("authorization"), ["superadmin"]);
  if (!actor) return fail("forbidden", 403);
  const db = getSupabaseAdmin();
  if (!db) return fail("missing_server_env", 500);

  const [funds, settings, months, lines, balances, movementFunds] = await Promise.all([
    db.from("profit_split_funds").select("id,name,percent,goal_lak,color,sort_order,is_active,account_label").order("sort_order").order("name"),
    db.from("profit_split_settings").select("rounding_unit_lak,remainder_fund_id").eq("id", true).maybeSingle(),
    db.from("profit_split_months").select("month_key,net_profit_lak,source,manual_reason,breakdown,carried_in_lak,allocatable_lak,carried_out_lak,outcome,note,created_by_user_id,created_at").order("month_key"),
    db.from("profit_split_lines").select("month_key,fund_id,fund_name,percent,amount_lak,transferred_at,transfer_ref,transfer_note,slip_path"),
    db.rpc("profit_split_fund_balances"),
    // Any ledger row, cancelled or not, keeps a fund from being deleted.
    db.from("profit_split_movements").select("fund_id,counterpart_fund_id"),
  ]);
  const error = funds.error || settings.error || months.error || lines.error || balances.error || movementFunds.error;
  if (error) return fail(profitSplitError(error.message), 500);

  const monthRows = (months.data || []) as MonthRow[];
  const creatorIds = [...new Set(monthRows.map((row) => row.created_by_user_id))];
  let creators: Record<string, string> = {};
  if (creatorIds.length) {
    const result = await db.from("users").select("id,full_name").in("id", creatorIds);
    if (result.error) return fail(result.error.message, 500);
    creators = Object.fromEntries((result.data || []).map((row) => [row.id, row.full_name]));
  }

  const lineRows = (lines.data || []) as LineRow[];
  const fundOrder = new Map((funds.data || []).map((fund, index) => [fund.id, index]));
  const usedFunds = new Set([
    ...lineRows.map((line) => line.fund_id),
    ...(movementFunds.data || []).flatMap((row) => [row.fund_id, row.counterpart_fund_id].filter(Boolean) as string[]),
  ]);
  const linesByMonth = new Map<string, ProfitSplitMonth["lines"]>();
  for (const line of lineRows.sort((a, b) => (fundOrder.get(a.fund_id) ?? 99) - (fundOrder.get(b.fund_id) ?? 99))) {
    const list = linesByMonth.get(line.month_key) || [];
    list.push({
      fund_id: line.fund_id, fund_name: line.fund_name, percent: Number(line.percent), amount_lak: Number(line.amount_lak),
      transferred_at: line.transferred_at, transfer_ref: line.transfer_ref, transfer_note: line.transfer_note, slip_path: line.slip_path,
    });
    linesByMonth.set(line.month_key, list);
  }

  const balanceByFund = new Map(((balances.data || []) as FundBalance[]).map((row) => [row.fund_id, {
    fund_id: row.fund_id,
    allocated_lak: Number(row.allocated_lak),
    transferred_lak: Number(row.transferred_lak),
    moved_in_lak: Number(row.moved_in_lak),
    moved_out_lak: Number(row.moved_out_lak),
    balance_lak: Number(row.balance_lak),
  }]));

  return NextResponse.json({
    balances: [...balanceByFund.values()],
    funds: ((funds.data || []) as ProfitFund[]).map((fund) => ({
      ...fund,
      percent: Number(fund.percent),
      goal_lak: fund.goal_lak === null ? null : Number(fund.goal_lak),
      has_history: usedFunds.has(fund.id),
    })),
    settings: {
      rounding_unit_lak: Number(settings.data?.rounding_unit_lak ?? 1000),
      remainder_fund_id: settings.data?.remainder_fund_id ?? null,
    },
    months: monthRows.map(({ created_by_user_id, ...row }) => ({
      ...row,
      net_profit_lak: Number(row.net_profit_lak),
      carried_in_lak: Number(row.carried_in_lak),
      allocatable_lak: Number(row.allocatable_lak),
      carried_out_lak: Number(row.carried_out_lak),
      created_by_name: creators[created_by_user_id] || "-",
      lines: linesByMonth.get(row.month_key) || [],
    })),
  }, { headers });
}

// Replace the fund list and settings.
export async function PUT(req: NextRequest) {
  const actor = await getActorFromAuthHeader(req.headers.get("authorization"), ["superadmin"]);
  if (!actor) return fail("ສະເພາະ superadmin ເທົ່ານັ້ນ", 403);
  const db = getSupabaseAdmin();
  if (!db) return fail("missing_server_env", 500);

  const body = await req.json().catch(() => null) as { funds?: unknown; roundingUnitLak?: unknown; remainderFundId?: unknown } | null;
  if (!Array.isArray(body?.funds) || body.funds.length > 20) return fail("ຂໍ້ມູນກອງທຶນບໍ່ຖືກຕ້ອງ", 400);

  const funds: ProfitFund[] = [];
  for (const [index, raw] of body.funds.entries()) {
    const item = raw as Record<string, unknown>;
    const goal = item.goal_lak === null || item.goal_lak === "" || item.goal_lak === undefined ? null : Number(item.goal_lak);
    const fund: ProfitFund = {
      id: typeof item.id === "string" ? item.id : "",
      name: typeof item.name === "string" ? item.name.trim() : "",
      percent: Number(item.percent),
      goal_lak: goal,
      color: item.color as ProfitFund["color"],
      account_label: typeof item.account_label === "string" ? item.account_label.trim() : "",
      sort_order: index + 1,
      is_active: item.is_active === true,
    };
    if (!UUID.test(fund.id) || !(FUND_COLORS as readonly string[]).includes(fund.color)) return fail("ຂໍ້ມູນກອງທຶນບໍ່ຖືກຕ້ອງ", 400);
    if (goal !== null && goal > MAX_GOAL_LAK) return fail("ເປົ້າໝາຍສູງເກີນໄປ", 400);
    if ((fund.account_label ?? "").length > 120) return fail("ບັນຊີປາຍທາງຍາວເກີນ 120 ຕົວອັກສອນ", 400);
    funds.push(fund);
  }
  const invalid = validateFunds(funds);
  if (invalid) return fail(invalid, 400);

  const roundingUnit = Number(body.roundingUnitLak);
  if (!(ROUNDING_UNITS as readonly number[]).includes(roundingUnit)) return fail("ການປັດເສດບໍ່ຖືກຕ້ອງ", 400);
  const remainderFundId = typeof body.remainderFundId === "string" && body.remainderFundId ? body.remainderFundId : null;
  if (remainderFundId && !funds.some((fund) => fund.id === remainderFundId && fund.is_active)) return fail("ກອງຮັບເສດຕ້ອງເປັນກອງທີ່ເປີດໃຊ້", 400);

  const { error } = await db.rpc("save_profit_split_funds", {
    p_actor_id: actor.profileId,
    p_funds: funds,
    p_rounding_unit_lak: roundingUnit,
    p_remainder_fund_id: remainderFundId,
  });
  if (error) {
    const status = /fund_in_use|invalid_funds|check constraint/.test(error.message) ? 400 : /forbidden/.test(error.message) ? 403 : 500;
    return fail(profitSplitError(error.message), status);
  }
  const settings: ProfitSplitSettings = { rounding_unit_lak: roundingUnit as ProfitSplitSettings["rounding_unit_lak"], remainder_fund_id: remainderFundId };
  return NextResponse.json({ ok: true, settings }, { headers });
}
