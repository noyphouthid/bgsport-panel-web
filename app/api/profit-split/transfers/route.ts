import { NextRequest, NextResponse } from "next/server";
import { getActorFromAuthHeader } from "@/lib/admin-api-auth";
import { getSupabaseAdmin } from "@/lib/supabase-admin";
import { SlipError, readSlipFile, removeSlips, uploadSlip } from "@/lib/profit-split-server";
import { isMonthKey, profitSplitError } from "@/lib/profit-split";

const headers = { "Cache-Control": "private, no-store" };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DATE = /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/;
const fail = (error: string, status: number) => NextResponse.json({ error }, { status, headers });
const text = (form: FormData, key: string) => String(form.get(key) ?? "").trim();
const todayInVientiane = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Vientiane" }).format(new Date());

/**
 * Record a transfer: one fund's share of a month (with an optional slip), or,
 * without fundId, every share of the month not transferred yet.
 * Multipart form: monthKey, fundId?, transferredOn (YYYY-MM-DD), ref?, note?, slip?
 */
export async function POST(req: NextRequest) {
  const actor = await getActorFromAuthHeader(req.headers.get("authorization"), ["superadmin"]);
  if (!actor) return fail("ສະເພາະ superadmin ເທົ່ານັ້ນ", 403);
  const db = getSupabaseAdmin();
  if (!db) return fail("missing_server_env", 500);

  const form = await req.formData().catch(() => null);
  if (!form) return fail("ຂໍ້ມູນບໍ່ຖືກຕ້ອງ", 400);
  const monthKey = text(form, "monthKey");
  const fundId = text(form, "fundId");
  const transferredOn = text(form, "transferredOn");
  const ref = text(form, "ref");
  const note = text(form, "note");
  if (!isMonthKey(monthKey) || (fundId && !UUID.test(fundId))) return fail("ຂໍ້ມູນບໍ່ຖືກຕ້ອງ", 400);
  const today = todayInVientiane();
  if (!DATE.test(transferredOn) || Number.isNaN(Date.parse(transferredOn)) || transferredOn > today) return fail("ວັນທີໂອນບໍ່ຖືກຕ້ອງ (ຫ້າມເປັນວັນໃນອະນາຄົດ)", 400);
  if (ref.length > 120 || note.length > 500) return fail("ຂໍ້ຄວາມຍາວເກີນກຳນົດ", 400);

  let slip: File | null;
  try {
    slip = readSlipFile(form);
  } catch (error) {
    return fail(error instanceof SlipError ? error.message : "ອ່ານຮູບບໍ່ສຳເລັດ", 400);
  }
  if (slip && !fundId) return fail("ແນບສະລິບໄດ້ເມື່ອບັນທຶກທີລະກອງ", 400);

  // Today keeps the clock time; an earlier day is stored at noon in Vientiane.
  const transferredAt = transferredOn === today ? new Date().toISOString() : `${transferredOn}T12:00:00+07:00`;

  let query = db.from("profit_split_lines").select("fund_id,slip_path,transferred_at").eq("month_key", monthKey);
  if (fundId) query = query.eq("fund_id", fundId);
  const existing = await query;
  if (existing.error) return fail(profitSplitError(existing.error.message), 500);
  const targets = (existing.data || []).filter((line) => fundId || !line.transferred_at);
  if (!targets.length) return fail(fundId ? "ບໍ່ພົບລາຍການນີ້" : "ທຸກກອງຂອງເດືອນນີ້ໂອນແລ້ວ", fundId ? 404 : 400);

  let slipPath: string | null = null;
  try {
    if (slip) slipPath = await uploadSlip(db, "transfers", slip, monthKey);
  } catch (error) {
    return fail(profitSplitError(error instanceof Error ? error.message : ""), 500);
  }

  const patch: Record<string, unknown> = {
    transferred_at: transferredAt,
    transferred_by_user_id: actor.profileId,
    transfer_ref: ref || null,
    transfer_note: note || null,
  };
  if (slipPath) patch.slip_path = slipPath;
  let update = db.from("profit_split_lines").update(patch).eq("month_key", monthKey);
  update = fundId ? update.eq("fund_id", fundId) : update.is("transferred_at", null);
  const { error } = await update;
  if (error) {
    await removeSlips(db, [slipPath]);
    return fail(profitSplitError(error.message), 500);
  }
  // A new slip replaces the old one.
  if (slipPath) await removeSlips(db, targets.map((line) => line.slip_path));
  return NextResponse.json({ ok: true, count: targets.length }, { headers });
}

// Undo a fund's transfer: clears its details and deletes its slip.
export async function DELETE(req: NextRequest) {
  const actor = await getActorFromAuthHeader(req.headers.get("authorization"), ["superadmin"]);
  if (!actor) return fail("ສະເພາະ superadmin ເທົ່ານັ້ນ", 403);
  const db = getSupabaseAdmin();
  if (!db) return fail("missing_server_env", 500);
  const monthKey = req.nextUrl.searchParams.get("month") || "";
  const fundId = req.nextUrl.searchParams.get("fund") || "";
  if (!isMonthKey(monthKey) || !UUID.test(fundId)) return fail("ຂໍ້ມູນບໍ່ຖືກຕ້ອງ", 400);

  const current = await db.from("profit_split_lines").select("slip_path").eq("month_key", monthKey).eq("fund_id", fundId).maybeSingle();
  if (current.error) return fail(profitSplitError(current.error.message), 500);
  if (!current.data) return fail("ບໍ່ພົບລາຍການນີ້", 404);

  const { error } = await db.from("profit_split_lines")
    .update({ transferred_at: null, transferred_by_user_id: null, transfer_ref: null, transfer_note: null, slip_path: null })
    .eq("month_key", monthKey).eq("fund_id", fundId);
  if (error) return fail(profitSplitError(error.message), 500);
  await removeSlips(db, [current.data.slip_path]);
  return NextResponse.json({ ok: true }, { headers });
}
