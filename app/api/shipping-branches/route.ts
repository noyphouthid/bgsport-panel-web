import { NextRequest, NextResponse } from "next/server";
import { getActorFromAuthHeader } from "@/lib/admin-api-auth";
import { getSupabaseAdmin } from "@/lib/supabase-admin";
import { fetchAllReportRows } from "@/lib/report-query";
import { loadCarriers } from "@/lib/shipping-carriers";
import { parseLaosVillages } from "@/lib/laos-villages";
import villageData from "@/lib/data/laos-villages.json";
import { MANAGED_BRANCH_COLUMNS, SHIPPING_BRANCH_MIGRATION, toManagedBranch, validateBranchInput, validateImportedChange, type ManagedBranchRow } from "@/lib/branch-settings";

export const runtime = "nodejs";
export const maxDuration = 60;

const villages = parseLaosVillages(villageData);
const headers = { "Cache-Control": "private, no-store" };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const fail = (error: string, status: number) => NextResponse.json({ error }, { status, headers });
// 23514: the old company check still refuses Mixay and buses.
const dbError = (error: { code?: string; message: string }, message: string) =>
  ["42703", "42P01", "PGRST204", "PGRST205", "23514"].includes(error.code || "") ? fail(`ກະລຸນາອັບເດດຖານຂໍ້ມູນກ່ອນ (${SHIPPING_BRANCH_MIGRATION})`, 409) : fail(message, 500);

async function setup(req: NextRequest) {
  const actor = await getActorFromAuthHeader(req.headers.get("authorization"), ["superadmin", "manager"]);
  if (!actor) return { error: fail("ບໍ່ມີສິດຈັດການສາຂາ", 403) };
  const db = getSupabaseAdmin();
  if (!db) return { error: fail("missing_server_env", 500) };
  return { db };
}

// Every branch of every carrier, active or not.
export async function GET(req: NextRequest) {
  const { db, error } = await setup(req);
  if (!db) return error;
  const result = await fetchAllReportRows<ManagedBranchRow>((from, to) =>
    db.from("shipping_branches").select(MANAGED_BRANCH_COLUMNS).order("id").range(from, to));
  if (result.error) return dbError(result.error, "ໂຫຼດສາຂາບໍ່ສຳເລັດ");
  return NextResponse.json({ branches: (result.data ?? []).map((row) => toManagedBranch(row, villages)) }, { headers });
}

async function isDuplicate(db: NonNullable<ReturnType<typeof getSupabaseAdmin>>, value: { company: string; branch_name: string; province: string; district: string }, exceptId?: string) {
  let query = db.from("shipping_branches").select("id")
    .eq("company", value.company).eq("branch_name", value.branch_name).eq("province", value.province).eq("district", value.district);
  if (exceptId) query = query.neq("id", exceptId);
  const { data, error } = await query.limit(1);
  if (error) throw error;
  return !!data?.length;
}

// Add a branch. JSON body: BranchInput.
export async function POST(req: NextRequest) {
  const { db, error } = await setup(req);
  if (!db) return error;
  const body = await req.json().catch(() => null);
  try {
    const { carriers } = await loadCarriers(db);
    const checked = validateBranchInput(body && typeof body === "object" ? body : {}, villages, carriers);
    if ("error" in checked) return fail(checked.error, 400);
    if (await isDuplicate(db, checked.value)) return fail("ມີສາຂານີ້ຢູ່ແລ້ວ", 409);
    const result = await db.from("shipping_branches").insert({ ...checked.value, is_custom: true }).select(MANAGED_BRANCH_COLUMNS).single<ManagedBranchRow>();
    if (result.error) throw result.error;
    return NextResponse.json({ branch: toManagedBranch(result.data, villages) }, { headers });
  } catch (cause) {
    return dbError(cause as { message: string }, "ບັນທຶກສາຂາບໍ່ສຳເລັດ");
  }
}

// Update a branch. JSON body: id plus BranchInput. Branches are hidden, never
// deleted, so an import cannot bring a removed one back.
export async function PATCH(req: NextRequest) {
  const { db, error } = await setup(req);
  if (!db) return error;
  const body = await req.json().catch(() => null);
  if (!body || typeof body !== "object" || !UUID.test(String(body.id ?? ""))) return fail("ຂໍ້ມູນບໍ່ຖືກຕ້ອງ", 400);
  try {
    const current = await db.from("shipping_branches").select(MANAGED_BRANCH_COLUMNS).eq("id", body.id).maybeSingle<ManagedBranchRow>();
    if (current.error) throw current.error;
    if (!current.data) return fail("ບໍ່ພົບສາຂານີ້", 404);
    let value: Record<string, unknown>;
    if (current.data.is_custom) {
      const checked = validateBranchInput(body, villages, (await loadCarriers(db)).carriers);
      if ("error" in checked) return fail(checked.error, 400);
      // A village typed in an import file but not in the official list has no code to send back.
      const { province, district, village, village_code } = current.data;
      if (!checked.value.village && !village_code && province === checked.value.province && district === checked.value.district) checked.value.village = village;
      if (await isDuplicate(db, checked.value, body.id)) return fail("ມີສາຂານີ້ຢູ່ແລ້ວ", 409);
      value = checked.value;
    } else {
      const checked = validateImportedChange(current.data, body, villages);
      if ("error" in checked) return fail(checked.error, 400);
      value = checked.value;
    }
    const result = await db.from("shipping_branches").update({ ...value, updated_at: new Date().toISOString() }).eq("id", body.id).select(MANAGED_BRANCH_COLUMNS).single<ManagedBranchRow>();
    if (result.error) throw result.error;
    return NextResponse.json({ branch: toManagedBranch(result.data, villages) }, { headers });
  } catch (cause) {
    return dbError(cause as { message: string }, "ບັນທຶກສາຂາບໍ່ສຳເລັດ");
  }
}
