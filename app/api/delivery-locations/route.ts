import { NextRequest, NextResponse } from "next/server";
import { getActorFromAuthHeader } from "@/lib/admin-api-auth";
import { getPageActor } from "@/lib/page-access";
import { loadCarriers } from "@/lib/shipping-carriers";
import { getSupabaseAdmin } from "@/lib/supabase-admin";
import { fetchAllReportRows, fetchReportRowsByIds } from "@/lib/report-query";
import { buildBranchDistrictLookup, DELIVERY_LOCATION_MIGRATION, validateLocationCorrections, type LocationBill, type LocationCorrection } from "@/lib/delivery-locations";

export const runtime = "nodejs";
export const maxDuration = 60;

const headers = { "Cache-Control": "private, no-store" };
const SETTINGS_PAGE = "/settings/delivery-locations";
const COLUMNS = "match_key,district_code,updated_by_name,updated_at";
const fail = (error: string, status: number) => NextResponse.json({ error }, { status, headers });
const isMissing = (error: { message: string; code?: string }) => ["42P01", "PGRST205"].includes(error.code || "");
const MIGRATION_MESSAGE = `ກະລຸນາອັບເດດຖານຂໍ້ມູນກ່ອນ (${DELIVERY_LOCATION_MIGRATION})`;

type RequestRow = {
  id: string; request_no: string; order_id: string | null; delivery_scheduled_at: string | null;
  transport_branch: string | null; transport_branch_code: string | null;
  transport_city: string | null; transport_province: string | null; transport_providers: string[] | null;
};
type BranchRow = Parameters<typeof buildBranchDistrictLookup>[0][number];

// Corrections for the delivery report. With ?view=review, also every transport
// bill for the settings page (whoever may open that page).
export async function GET(req: NextRequest) {
  const review = req.nextUrl.searchParams.get("view") === "review";
  const auth = req.headers.get("authorization");
  const actor = review ? await getPageActor(auth, SETTINGS_PAGE) : await getActorFromAuthHeader(auth, ["superadmin", "admin", "manager", "accountant"]);
  if (!actor) return fail("ບໍ່ມີສິດເຂົ້າເຖິງຂໍ້ມູນນີ້", 403);
  const db = getSupabaseAdmin();
  if (!db) return fail("missing_server_env", 500);

  const corrections = await fetchAllReportRows<LocationCorrection>((from, to) =>
    db.from("delivery_location_corrections").select(COLUMNS).order("match_key").range(from, to));
  const ready = !corrections.error || !isMissing(corrections.error);
  if (corrections.error && ready) return fail("ໂຫຼດການແກ້ໄຂບໍ່ສຳເລັດ", 500);
  const base = { ready, migration: DELIVERY_LOCATION_MIGRATION, corrections: corrections.data ?? [] };
  if (!review) return NextResponse.json(base, { headers });

  const [requests, branches, carriers] = await Promise.all([
    fetchAllReportRows<RequestRow>((from, to) =>
      db.from("shipment_delivery_requests")
        .select("id,request_no,order_id,delivery_scheduled_at,transport_branch,transport_branch_code,transport_city,transport_province,transport_providers")
        .eq("delivery_method", "transport").order("id").range(from, to)),
    fetchAllReportRows<BranchRow>((from, to) =>
      db.from("shipping_branches").select("company,branch_code,branch_name,province,district").order("id").range(from, to)),
    loadCarriers(db).catch(() => null),
  ]);
  if (requests.error) return fail("ໂຫຼດໃບຈັດສົ່ງບໍ່ສຳເລັດ", 500);
  if (branches.error || !carriers) return fail("ໂຫຼດສາຂາຂົນສົ່ງບໍ່ສຳເລັດ", 500);
  const orders = await fetchReportRowsByIds<{ id: string; order_code: string }>(
    (requests.data ?? []).map((row) => row.order_id || ""),
    (ids) => db.from("orders").select("id,order_code").in("id", ids),
  );
  if (orders.error) return fail("ໂຫຼດອໍເດີບໍ່ສຳເລັດ", 500);
  const orderCodes = new Map((orders.data ?? []).map((order) => [order.id, order.order_code]));
  const branchDistrict = buildBranchDistrictLookup(branches.data ?? [], carriers.carriers);
  const bills: LocationBill[] = (requests.data ?? []).map((row) => ({
    id: row.id,
    requestNo: row.request_no,
    orderCode: orderCodes.get(row.order_id || "") || "-",
    scheduledAt: row.delivery_scheduled_at,
    branch: row.transport_branch || "",
    carriers: row.transport_providers ?? [],
    province: row.transport_province || "",
    district: row.transport_city || "",
    branchCode: branchDistrict(row.transport_providers ?? [], row.transport_branch_code, row.transport_branch),
  }));
  return NextResponse.json({ ...base, bills }, { headers });
}

async function setup(req: NextRequest) {
  const actor = await getPageActor(req.headers.get("authorization"), SETTINGS_PAGE);
  if (!actor) return { error: fail("ບໍ່ມີສິດແກ້ໄຂຂໍ້ມູນນີ້", 403) };
  const db = getSupabaseAdmin();
  if (!db) return { error: fail("missing_server_env", 500) };
  return { db, actor };
}

// Save corrections or confirmations. JSON body: { items: LocationCorrectionInput[] }.
export async function PUT(req: NextRequest) {
  const { db, actor, error } = await setup(req);
  if (!db) return error;
  const body = await req.json().catch(() => null);
  const checked = validateLocationCorrections(body?.items);
  if ("error" in checked) return fail(checked.error, 400);
  const now = new Date().toISOString();
  const result = await db.from("delivery_location_corrections")
    .upsert(checked.rows.map((row) => ({ ...row, updated_by_user_id: actor.profileId, updated_by_name: actor.fullName, updated_at: now })), { onConflict: "match_key" })
    .select(COLUMNS);
  if (result.error) return isMissing(result.error) ? fail(MIGRATION_MESSAGE, 409) : fail("ບັນທຶກບໍ່ສຳເລັດ", 500);
  return NextResponse.json({ corrections: result.data }, { headers });
}

// Undo one correction: the automatic match applies again. JSON body: { key }.
export async function DELETE(req: NextRequest) {
  const { db, error } = await setup(req);
  if (!db) return error;
  const body = await req.json().catch(() => null);
  if (typeof body?.key !== "string" || !/^(?:text|bill):/.test(body.key)) return fail("ຂໍ້ມູນບໍ່ຖືກຕ້ອງ", 400);
  const result = await db.from("delivery_location_corrections").delete().eq("match_key", body.key);
  if (result.error) return isMissing(result.error) ? fail(MIGRATION_MESSAGE, 409) : fail("ຍົກເລີກບໍ່ສຳເລັດ", 500);
  return NextResponse.json({ ok: true }, { headers });
}
