import { NextRequest, NextResponse } from "next/server";
import { getActorFromAuthHeader } from "@/lib/admin-api-auth";
import { BUILTIN_CARRIERS } from "@/lib/transport-branches";
import { loadCarriers } from "@/lib/shipping-carriers";
import { parseLaosVillages } from "@/lib/laos-villages";
import villageData from "@/lib/data/laos-villages.json";

import { getSupabaseAdmin } from "@/lib/supabase-admin";
import {
  loadImportedTransportBranches,
  ShippingBranchDirectoryError,
} from "@/lib/shipping-branches";

export const runtime = "nodejs";
export const maxDuration = 60;

const villages = parseLaosVillages(villageData);

export async function GET(request: NextRequest) {
  const actor = await getActorFromAuthHeader(
    request.headers.get("authorization"),
  );
  if (!actor)
    return NextResponse.json(
      { message: "ກະລຸນາເຂົ້າລະບົບໃໝ່" },
      { status: 401 },
    );
  const provider = request.nextUrl.searchParams.get("provider") || "";
  try {
    const db = getSupabaseAdmin();
    const carrier =
      BUILTIN_CARRIERS.find((item) => item.id === provider) ??
      (db && (await loadCarriers(db)).carriers.find((item) => item.id === provider));
    if (!carrier)
      return NextResponse.json(
        { message: "ບໍ່ຮອງຮັບຂົນສົ່ງນີ້" },
        { status: 400 },
      );
    const directory = await loadImportedTransportBranches(
      db,
      provider,
      Date.now,
      villages,
      carrier,
    );
    return NextResponse.json(directory, {
      headers: { "Cache-Control": "private, no-store" },
    });
  } catch (error) {
    if (error instanceof ShippingBranchDirectoryError)
      return NextResponse.json(
        { message: error.message },
        { status: error.status },
      );
    return NextResponse.json(
      { message: "ໂຫຼດສາຂາບໍ່ສຳເລັດ ກະລຸນາລອງໃໝ່ ຫຼືປ້ອນທີ່ຢູ່ເອງ" },
      { status: 502 },
    );
  }
}
