import { NextRequest, NextResponse } from "next/server";
import type { SupabaseClient } from "@supabase/supabase-js";
import { getActorFromAuthHeader } from "@/lib/admin-api-auth";
import { getSupabaseAdmin } from "@/lib/supabase-admin";
import { SlipError, readSlipFile, removeSlips, uploadSlip } from "@/lib/profit-split-server";
import { profitSplitError, type FundBalance, type MovementInput, type ProfitSplitMovement } from "@/lib/profit-split";

const headers = { "Cache-Control": "private, no-store" };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DATE = /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/;
const KINDS: MovementInput[] = ["withdraw", "deposit", "move"];
const fail = (error: string, status: number) => NextResponse.json({ error }, { status, headers });
const statusOf = (message: string) => (/forbidden/.test(message) ? 403 : /invalid_|balance_negative|fund_not_found|movement_not_found|check constraint/.test(message) ? 400 : 500);
const text = (form: FormData, key: string) => String(form.get(key) ?? "").trim();

type MovementRow = Omit<ProfitSplitMovement, "created_by_name"> & { created_by_user_id: string };

async function creatorNames(db: SupabaseClient, ids: string[]): Promise<Record<string, string> | Error> {
  const unique = [...new Set(ids)];
  if (!unique.length) return {};
  const result = await db.from("users").select("id,full_name").in("id", unique);
  if (result.error) return new Error(result.error.message);
  return Object.fromEntries((result.data || []).map((row) => [row.id, row.full_name]));
}

// One fund's ledger: its monthly shares and every movement, with its balance.
export async function GET(req: NextRequest) {
  const actor = await getActorFromAuthHeader(req.headers.get("authorization"), ["superadmin"]);
  if (!actor) return fail("forbidden", 403);
  const db = getSupabaseAdmin();
  if (!db) return fail("missing_server_env", 500);
  // ?year=YYYY: every fund's movements dated in that year, for the yearly export.
  const year = req.nextUrl.searchParams.get("year");
  if (year !== null) {
    if (!/^[1-9][0-9]{3}$/.test(year)) return fail("ປີບໍ່ຖືກຕ້ອງ", 400);
    const result = await db.from("profit_split_movements")
      .select("id,group_id,fund_id,kind,amount_lak,counterpart_fund_id,occurred_on,title,note,slip_path,created_by_user_id,created_at,cancelled_at,cancel_reason")
      .gte("occurred_on", `${year}-01-01`).lte("occurred_on", `${year}-12-31`)
      .order("occurred_on").order("created_at");
    if (result.error) return fail(profitSplitError(result.error.message), 500);
    const rows = (result.data || []) as MovementRow[];
    const creators = await creatorNames(db, rows.map((row) => row.created_by_user_id));
    if (creators instanceof Error) return fail(creators.message, 500);
    return NextResponse.json({ movements: rows.map(({ created_by_user_id, ...row }) => ({ ...row, amount_lak: Number(row.amount_lak), created_by_name: creators[created_by_user_id] || "-" })) }, { headers });
  }

  const fundId = req.nextUrl.searchParams.get("fund") || "";
  if (!UUID.test(fundId)) return fail("ບໍ່ພົບກອງທຶນ", 400);

  const [lines, movements, balances] = await Promise.all([
    db.from("profit_split_lines").select("month_key,amount_lak,percent,transferred_at,transfer_ref,slip_path").eq("fund_id", fundId).order("month_key"),
    db.from("profit_split_movements")
      .select("id,group_id,fund_id,kind,amount_lak,counterpart_fund_id,occurred_on,title,note,slip_path,created_by_user_id,created_at,cancelled_at,cancel_reason")
      .eq("fund_id", fundId).order("occurred_on").order("created_at"),
    db.rpc("profit_split_fund_balances"),
  ]);
  const error = lines.error || movements.error || balances.error;
  if (error) return fail(profitSplitError(error.message), 500);

  const rows = (movements.data || []) as MovementRow[];
  const creators = await creatorNames(db, rows.map((row) => row.created_by_user_id));
  if (creators instanceof Error) return fail(creators.message, 500);
  const balance = ((balances.data || []) as FundBalance[]).find((row) => row.fund_id === fundId);

  return NextResponse.json({
    balance: balance ? {
      fund_id: fundId,
      allocated_lak: Number(balance.allocated_lak),
      transferred_lak: Number(balance.transferred_lak),
      moved_in_lak: Number(balance.moved_in_lak),
      moved_out_lak: Number(balance.moved_out_lak),
      balance_lak: Number(balance.balance_lak),
    } : null,
    lines: (lines.data || []).map((line) => ({ ...line, amount_lak: Number(line.amount_lak), percent: Number(line.percent) })),
    movements: rows.map(({ created_by_user_id, ...row }) => ({ ...row, amount_lak: Number(row.amount_lak), created_by_name: creators[created_by_user_id] || "-" })),
  }, { headers });
}

/**
 * Record money spent from, put into, or moved between funds.
 * Multipart form: kind, fundId, targetFundId (move), amountLak, occurredOn, title, note?, slip?
 */
export async function POST(req: NextRequest) {
  const actor = await getActorFromAuthHeader(req.headers.get("authorization"), ["superadmin"]);
  if (!actor) return fail("ສະເພາະ superadmin ເທົ່ານັ້ນ", 403);
  const db = getSupabaseAdmin();
  if (!db) return fail("missing_server_env", 500);

  const form = await req.formData().catch(() => null);
  if (!form) return fail("ຂໍ້ມູນບໍ່ຖືກຕ້ອງ", 400);
  const kind = text(form, "kind") as MovementInput;
  const fundId = text(form, "fundId");
  const targetFundId = text(form, "targetFundId");
  const amount = Number(text(form, "amountLak").replace(/,/g, ""));
  const occurredOn = text(form, "occurredOn");
  const title = text(form, "title");
  const note = text(form, "note");
  if (!KINDS.includes(kind) || !UUID.test(fundId) || (kind === "move" && !UUID.test(targetFundId))) return fail("ຂໍ້ມູນບໍ່ຖືກຕ້ອງ", 400);
  if (!Number.isSafeInteger(amount) || amount <= 0) return fail("ຈຳນວນເງິນບໍ່ຖືກຕ້ອງ", 400);
  if (!DATE.test(occurredOn)) return fail("ວັນທີບໍ່ຖືກຕ້ອງ", 400);
  if (!title || title.length > 200) return fail("ກະລຸນາໃສ່ລາຍການ (ບໍ່ເກີນ 200 ຕົວອັກສອນ)", 400);
  if (note.length > 500) return fail("ໝາຍເຫດຍາວເກີນ 500 ຕົວອັກສອນ", 400);

  let slipPath: string | null = null;
  try {
    const slip = readSlipFile(form);
    if (slip) slipPath = await uploadSlip(db, "movements", slip, occurredOn);
  } catch (error) {
    if (error instanceof SlipError) return fail(error.message, 400);
    return fail(profitSplitError(error instanceof Error ? error.message : ""), 500);
  }

  const { data, error } = await db.rpc("record_profit_split_movement", {
    p_actor_id: actor.profileId,
    p_kind: kind,
    p_fund_id: fundId,
    p_target_fund_id: kind === "move" ? targetFundId : null,
    p_amount_lak: amount,
    p_occurred_on: occurredOn,
    p_title: title,
    p_note: note || null,
    p_slip_path: slipPath,
  });
  if (error) {
    await removeSlips(db, [slipPath]);
    return fail(profitSplitError(error.message), statusOf(error.message));
  }
  return NextResponse.json({ ok: true, groupId: data }, { headers });
}

// Cancel a movement (both sides of a move). The row stays, marked cancelled.
export async function DELETE(req: NextRequest) {
  const actor = await getActorFromAuthHeader(req.headers.get("authorization"), ["superadmin"]);
  if (!actor) return fail("ສະເພາະ superadmin ເທົ່ານັ້ນ", 403);
  const db = getSupabaseAdmin();
  if (!db) return fail("missing_server_env", 500);
  const groupId = req.nextUrl.searchParams.get("group") || "";
  const reason = (req.nextUrl.searchParams.get("reason") || "").trim();
  if (!UUID.test(groupId)) return fail("ຂໍ້ມູນບໍ່ຖືກຕ້ອງ", 400);
  if (reason.length > 500) return fail("ເຫດຜົນຍາວເກີນ 500 ຕົວອັກສອນ", 400);
  const { error } = await db.rpc("cancel_profit_split_movement", { p_actor_id: actor.profileId, p_group_id: groupId, p_reason: reason || null });
  if (error) return fail(profitSplitError(error.message), statusOf(error.message));
  return NextResponse.json({ ok: true }, { headers });
}
