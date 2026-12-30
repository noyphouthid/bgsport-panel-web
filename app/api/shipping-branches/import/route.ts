import { randomUUID } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { getActorFromAuthHeader } from "@/lib/admin-api-auth";
import { IMPORT_LIMIT, planBranchImport, type ImportRow } from "@/lib/branch-import";
import { MANAGED_BRANCH_COLUMNS, SHIPPING_BRANCH_MIGRATION, type ManagedBranchRow } from "@/lib/branch-settings";
import villageData from "@/lib/data/laos-villages.json";
import { parseLaosVillages } from "@/lib/laos-villages";
import { fetchAllReportRows } from "@/lib/report-query";
import { loadCarriers } from "@/lib/shipping-carriers";
import { getSupabaseAdmin } from "@/lib/supabase-admin";

export const runtime = "nodejs";
export const maxDuration = 60;

const villages = parseLaosVillages(villageData);
const headers = { "Cache-Control": "private, no-store" };
const fail = (error: string, status: number) => NextResponse.json({ error }, { status, headers });
const text = (value: unknown) => (typeof value === "string" ? value.slice(0, 500) : "");

// JSON body: provider, rows and commit. Without commit nothing is written: the
// answer is the preview. With commit the file is checked again and the good rows
// are saved in one statement, so a failure saves none of them.
export async function POST(req: NextRequest) {
  if (!(await getActorFromAuthHeader(req.headers.get("authorization"), ["superadmin", "manager"]))) return fail("ບໍ່ມີສິດຈັດການສາຂາ", 403);
  const db = getSupabaseAdmin();
  if (!db) return fail("missing_server_env", 500);
  const body = await req.json().catch(() => null);
  if (!Array.isArray(body?.rows) || !body.rows.length || body.rows.length > IMPORT_LIMIT) return fail("ຂໍ້ມູນໃນໄຟລ໌ບໍ່ຖືກຕ້ອງ", 400);
  const rows: ImportRow[] = body.rows.map((row: Partial<ImportRow> | null, index: number) => ({
    line: Number.isSafeInteger(row?.line) ? Number(row?.line) : index + 1,
    name: text(row?.name), code: text(row?.code), province: text(row?.province), district: text(row?.district), village: text(row?.village),
  }));
  try {
    const { carriers } = await loadCarriers(db);
    const carrier = carriers.find((item) => item.id === body.provider);
    if (!carrier) return fail("ກະລຸນາເລືອກຂົນສົ່ງ", 400);
    const existing = await fetchAllReportRows<ManagedBranchRow>((from, to) =>
      db.from("shipping_branches").select(MANAGED_BRANCH_COLUMNS).eq("company", carrier.company).order("id").range(from, to));
    if (existing.error) throw existing.error;
    const { planned, writes } = planBranchImport(rows, existing.data ?? [], carrier, villages);
    if (body.commit === true && writes.length) {
      const now = new Date().toISOString();
      const { error } = await db.from("shipping_branches").upsert(writes.map((row) => ({ ...row, id: row.id ?? randomUUID(), is_custom: true, updated_at: now })));
      if (error) throw error;
    }
    return NextResponse.json({ rows: planned, saved: body.commit === true ? writes.length : 0 }, { headers });
  } catch (cause) {
    const code = (cause as { code?: string }).code ?? "";
    return ["42703", "42P01", "PGRST204", "PGRST205", "23514"].includes(code) ? fail(`ກະລຸນາອັບເດດຖານຂໍ້ມູນກ່ອນ (${SHIPPING_BRANCH_MIGRATION})`, 409) : fail("ນຳເຂົ້າສາຂາບໍ່ສຳເລັດ ບໍ່ມີຂໍ້ມູນຖືກບັນທຶກ", 500);
  }
}
