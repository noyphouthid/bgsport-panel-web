import type { SupabaseClient } from "@supabase/supabase-js";
import { resolveLaosDistrict } from "@/lib/laos-districts";
import { branchPoint, matchLaosVillage, type LaosVillage } from "@/lib/laos-villages";
import {
  BUILTIN_CARRIERS,
  normalizeTransportBranches,
  type TransportBranchDirectory,
  type BranchProvider,
  type Carrier,
} from "@/lib/transport-branches";

export class ShippingBranchDirectoryError extends Error {
  constructor(
    message: string,
    public status = 503,
  ) {
    super(message);
  }
}

// Read only the fields used by the picker. Raw source payloads/contact details
// stay in the database. No carrier API or cached API directory is a fallback.
const BRANCH_COLUMNS = "id,source_id,branch_name,branch_code,province,district,village,address,latitude,longitude";

type BranchLocation = { province: string | null; district: string | null; village?: string | null; address?: string | null; latitude?: number | null; longitude?: number | null; village_code?: string | null };

/** The carrier's own village text. Unitel keeps it only in "…, village, district, province, Laos". */
const carrierVillage = (provider: BranchProvider, row: BranchLocation) =>
  row.village?.trim() || (provider === "unitel" && row.address?.split(",").at(-4)?.trim()) || "";

/** Links a branch to its official village. */
export function locateBranch(provider: BranchProvider, row: BranchLocation, villages: ReadonlyMap<string, readonly LaosVillage[]>) {
  const district = resolveLaosDistrict(row.province, row.district);
  const candidates = district ? villages.get(district.code) ?? [] : [];
  const name = carrierVillage(provider, row);
  const point = { lat: row.latitude ?? null, lon: row.longitude ?? null };
  // A village chosen in settings wins over the automatic match.
  const village = candidates.find((item) => item.code === row.village_code) ?? matchLaosVillage(candidates, name, point);
  return { districtCode: district?.code ?? null, villageCode: village?.code ?? null, ...branchPoint(candidates, village, point) };
}

export async function loadImportedTransportBranches(
  client: Pick<SupabaseClient, "from"> | null,
  provider: BranchProvider,
  now: () => number = Date.now,
  villages: ReadonlyMap<string, readonly LaosVillage[]> = new Map(),
  carrier: Carrier | undefined = BUILTIN_CARRIERS.find((item) => item.id === provider),
): Promise<TransportBranchDirectory> {
  if (!client)
    throw new ShippingBranchDirectoryError("ບໍ່ສາມາດເຊື່ອມຕໍ່ຖານຂໍ້ມູນສາຂາໄດ້");
  if (!carrier) throw new ShippingBranchDirectoryError("ບໍ່ຮອງຮັບຂົນສົ່ງນີ້", 400);
  const carrierName = carrier.name;
  const migration =
    provider === "anousith"
      ? "20261018_import_anousith_branches.sql"
      : "20261019_import_hal_unitel_branches.sql";
  const rows: {
    id: string;
    source_id: string | null;
    branch_name: string;
    branch_code: string | null;
    province: string | null;
    district: string | null;
    village?: string | null;
    address?: string | null;
    latitude?: number | null;
    longitude?: number | null;
    village_code?: string | null;
  }[] = [];
  const seenIds = new Set<string>();
  const seenSourceIds = new Set<string>();
  let total: number | null = null;
  let columns = `${BRANCH_COLUMNS},village_code`;
  for (let page = 0; page < 100; page++) {
    const fetchPage = () => client
      .from("shipping_branches")
      .select(columns, { count: "exact" })
      .eq("company", carrier.company)
      .eq("is_active", true)
      .order("id", { ascending: true })
      .range(rows.length, rows.length + 199)
      .returns<typeof rows>();
    let { data, error, count } = await fetchPage();
    // Before 20270104_manage_shipping_branches.sql there is no chosen village.
    if (error?.code === "42703" && columns !== BRANCH_COLUMNS) {
      columns = BRANCH_COLUMNS;
      ({ data, error, count } = await fetchPage());
    }
    if (error) {
      if (["PGRST205", "42P01", "42703", "PGRST204"].includes(error.code)) {
        throw new ShippingBranchDirectoryError(
          `ກະລຸນານຳເຂົ້າສາຂາ ${carrierName} ກ່ອນ (${migration})`,
        );
      }
      throw new ShippingBranchDirectoryError(
        `ໂຫຼດສາຂາ ${carrierName} ທີ່ນຳເຂົ້າບໍ່ສຳເລັດ ກະລຸນາລອງໃໝ່`,
      );
    }
    if (
      !Array.isArray(data) ||
      count === null ||
      !Number.isSafeInteger(count) ||
      count < 0 ||
      count > 20000 ||
      (total !== null && count !== total)
    ) {
      throw new ShippingBranchDirectoryError(
        `ລາຍຊື່ສາຂາ ${carrierName} ມີການປ່ຽນແປງ ກະລຸນາລອງໃໝ່`,
      );
    }
    total = count;
    // Mixay, buses and added carriers start empty until branches are added in settings.
    if (total === 0 && !carrier.sourceUrl)
      return { provider, branches: [], source: "supabase", sourceUrl: "", fetchedAt: new Date(now()).toISOString(), stale: false };
    if (total === 0)
      throw new ShippingBranchDirectoryError(
        `ຍັງບໍ່ມີສາຂາ ${carrierName} ທີ່ນຳເຂົ້າ ກະລຸນານຳເຂົ້າລາຍຊື່ສາຂາກ່ອນ`,
        409,
      );
    if (!data.length || rows.length + data.length > total)
      throw new ShippingBranchDirectoryError(
        `ລາຍຊື່ສາຂາ ${carrierName} ບໍ່ຄົບ ກະລຸນາລອງໃໝ່`,
      );
    for (const row of data) {
      if (
        typeof row.id !== "string" ||
        !row.id.trim() ||
        typeof row.branch_name !== "string" ||
        !row.branch_name.trim() ||
        seenIds.has(row.id) ||
        (row.source_id && seenSourceIds.has(row.source_id))
      ) {
        throw new ShippingBranchDirectoryError(
          `ຂໍ້ມູນສາຂາ ${carrierName} ຊ້ຳ ຫຼືບໍ່ສົມບູນ ກະລຸນາກວດສອບລາຍຊື່ທີ່ນຳເຂົ້າ`,
        );
      }
      seenIds.add(row.id);
      if (row.source_id) seenSourceIds.add(row.source_id);
      rows.push(row);
    }
    if (rows.length === total) {
      const branches = normalizeTransportBranches(
        "anousith",
        rows.map((row) => ({
          id_branch: row.source_id || row.id,
          branch_name: row.branch_name,
          branch_code: row.branch_code,
          provinceID: { provinceName: row.province },
          districtName: row.district,
          public: 1,
        })),
      );
      if (branches.length !== total)
        throw new ShippingBranchDirectoryError(
          `ຂໍ້ມູນສາຂາ ${carrierName} ບໍ່ສົມບູນ`,
        );
      const located = new Map(rows.map((row) => {
        const place = locateBranch(provider, row, villages);
        const official = villages.get(place.districtCode ?? "")?.find((item) => item.code === place.villageCode)?.name;
        return [row.source_id || row.id, { ...place, village: official ?? carrierVillage(provider, row).replace(/^ບ້ານ\s*/, "") }];
      }));
      return {
        provider,
        branches: branches.map((branch) => ({ ...branch, ...located.get(branch.id) })),
        source: "supabase",
        sourceUrl: carrier.sourceUrl,
        fetchedAt: new Date(now()).toISOString(),
        stale: false,
      };
    }
  }
  throw new ShippingBranchDirectoryError(
    `ລາຍຊື່ສາຂາ ${carrierName} ເກີນຂີດຈຳກັດ`,
  );
}
