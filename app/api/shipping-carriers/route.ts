import { randomUUID } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { getActorFromAuthHeader } from "@/lib/admin-api-auth";
import { getPageActor } from "@/lib/page-access";
import { loadCarriers, SHIPPING_CARRIER_MIGRATION, validateCarrierName } from "@/lib/shipping-carriers";
import { getSupabaseAdmin } from "@/lib/supabase-admin";

export const runtime = "nodejs";

const headers = { "Cache-Control": "private, no-store" };
const fail = (error: string, status: number) => NextResponse.json({ error }, { status, headers });
const needsMigration = () => fail(`ກະລຸນາອັບເດດຖານຂໍ້ມູນກ່ອນ (${SHIPPING_CARRIER_MIGRATION})`, 409);
const saveError = (error: { code?: string }) => (error.code === "23505" ? fail("ມີຂົນສົ່ງນີ້ຢູ່ແລ້ວ", 409) : fail("ບັນທຶກຂົນສົ່ງບໍ່ສຳເລັດ", 500));

// Everyone who makes bills needs the list; only names and visibility are returned.
export async function GET(req: NextRequest) {
  if (!(await getActorFromAuthHeader(req.headers.get("authorization")))) return fail("ກະລຸນາເຂົ້າລະບົບໃໝ່", 401);
  const db = getSupabaseAdmin();
  if (!db) return fail("missing_server_env", 500);
  try {
    return NextResponse.json(await loadCarriers(db), { headers });
  } catch {
    return fail("ໂຫຼດລາຍຊື່ຂົນສົ່ງບໍ່ສຳເລັດ", 500);
  }
}

async function setup(req: NextRequest) {
  if (!(await getPageActor(req.headers.get("authorization"), "/settings/shipping-branches"))) return { error: fail("ບໍ່ມີສິດຈັດການຂົນສົ່ງ", 403) };
  const db = getSupabaseAdmin();
  if (!db) return { error: fail("missing_server_env", 500) };
  const body = await req.json().catch(() => null);
  return { db, body: (body && typeof body === "object" ? body : {}) as Record<string, unknown> };
}

// Add a carrier. JSON body: name.
export async function POST(req: NextRequest) {
  const { db, body, error } = await setup(req);
  if (!db) return error;
  try {
    const { carriers, ready } = await loadCarriers(db);
    if (!ready) return needsMigration();
    const name = validateCarrierName(body.name, carriers);
    if ("error" in name) return fail(name.error, 400);
    const result = await db.from("shipping_carriers").insert({ company: `C-${randomUUID().slice(0, 8).toUpperCase()}`, name: name.value });
    if (result.error) return saveError(result.error);
    return NextResponse.json(await loadCarriers(db), { headers });
  } catch {
    return fail("ບັນທຶກຂົນສົ່ງບໍ່ສຳເລັດ", 500);
  }
}

// Rename or hide a carrier. JSON body: id, and name and/or isActive. Carriers are never deleted.
export async function PATCH(req: NextRequest) {
  const { db, body, error } = await setup(req);
  if (!db) return error;
  try {
    const { carriers, ready } = await loadCarriers(db);
    if (!ready) return needsMigration();
    const carrier = carriers.find((item) => item.id === body.id);
    if (!carrier) return fail("ບໍ່ພົບຂົນສົ່ງນີ້", 404);
    const value: Record<string, unknown> = {};
    if (typeof body.isActive === "boolean") value.is_active = body.isActive;
    if (body.name !== undefined && body.name !== carrier.name) {
      if (!carrier.isCustom) return fail("ຂົນສົ່ງຫຼັກປ່ຽນຊື່ບໍ່ໄດ້", 400);
      const name = validateCarrierName(body.name, carriers, carrier.id);
      if ("error" in name) return fail(name.error, 400);
      // Bills find their carrier by this name.
      const used = await Promise.all([
        db.from("transport_notes").select("id").contains("transporters", [carrier.name]).limit(1),
        db.from("shipment_delivery_requests").select("id").contains("transport_providers", [carrier.name]).limit(1),
      ]);
      if (used.some((result) => result.error)) return fail("ກວດສອບໃບບິນເກົ່າບໍ່ສຳເລັດ", 500);
      if (used.some((result) => result.data?.length)) return fail("ມີໃບບິນໃຊ້ຊື່ນີ້ແລ້ວ ຈຶ່ງປ່ຽນຊື່ບໍ່ໄດ້", 409);
      value.name = name.value;
    }
    if (!Object.keys(value).length) return fail("ບໍ່ມີຂໍ້ມູນປ່ຽນແປງ", 400);
    const result = await db.from("shipping_carriers").update({ ...value, updated_at: new Date().toISOString() }).eq("company", carrier.company);
    if (result.error) return saveError(result.error);
    return NextResponse.json(await loadCarriers(db), { headers });
  } catch {
    return fail("ບັນທຶກຂົນສົ່ງບໍ່ສຳເລັດ", 500);
  }
}
