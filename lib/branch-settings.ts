import { LAOS_DISTRICTS, resolveLaosDistrict } from "@/lib/laos-districts";
import { LAOS_PROVINCES } from "@/lib/laos-provinces";
import type { LaosVillage } from "@/lib/laos-villages";
import { locateBranch } from "@/lib/shipping-branches";
import { BUILTIN_CARRIERS, type BranchProvider, type Carrier } from "@/lib/transport-branches";

export const SHIPPING_BRANCH_MIGRATION = "20270104_manage_shipping_branches.sql";
export const MANAGED_BRANCH_COLUMNS = "id,company,branch_name,branch_code,province,district,village,address,latitude,longitude,village_code,is_custom,is_active";

export type ManagedBranchRow = {
  id: string; company: string; branch_name: string; branch_code: string | null; province: string | null; district: string | null;
  village: string | null; address: string | null; latitude: number | null; longitude: number | null;
  village_code: string | null; is_custom: boolean; is_active: boolean;
};
export type ManagedBranch = {
  id: string; provider: BranchProvider; name: string; code: string; districtCode: string | null; place: string;
  villageCode: string | null; village: string; villageChosen: boolean; isCustom: boolean; isActive: boolean;
};
export type BranchInput = { provider: string; name: string; code: string; districtCode: string; villageCode: string; isActive: boolean };
export type BranchValues = {
  company: string; branch_name: string; branch_code: string | null; province: string; district: string;
  village: string | null; village_code: string | null; is_active: boolean;
};
type Villages = ReadonlyMap<string, readonly LaosVillage[]>;

const districts = new Map(LAOS_DISTRICTS.map((district) => [district.code, district]));
const provinces = new Map<string, string>(LAOS_PROVINCES.map((province) => [province.id, province.name]));
const providers = new Map(BUILTIN_CARRIERS.map((carrier) => [carrier.company, carrier.id]));
const clean = (value: unknown) => (typeof value === "string" ? value.normalize("NFC").replace(/[\u200b-\u200d\ufeff]/g, "").replace(/\s+/g, " ").trim() : "");

export function toManagedBranch(row: ManagedBranchRow, villages: Villages): ManagedBranch {
  // An added carrier uses its company key as its id.
  const provider = providers.get(row.company) ?? row.company;
  const { districtCode, villageCode } = locateBranch(provider, row, villages);
  const district = districtCode ? districts.get(districtCode) : undefined;
  return {
    id: row.id, provider, name: row.branch_name, code: row.branch_code ?? "", districtCode,
    place: district ? `${district.name} · ${provinces.get(district.provinceId)}` : [row.district, row.province].filter(Boolean).join(" · "),
    villageCode, village: villages.get(districtCode ?? "")?.find((item) => item.code === villageCode)?.name ?? "",
    villageChosen: !!row.village_code && row.village_code === villageCode, isCustom: row.is_custom, isActive: row.is_active,
  };
}

/** Columns of a branch added by the shop. Buses have no branch codes. */
export function validateBranchInput(input: Partial<Record<keyof BranchInput, unknown>>, villages: Villages, carriers: readonly Carrier[] = BUILTIN_CARRIERS): { error: string } | { value: BranchValues } {
  const provider = clean(input.provider), name = clean(input.name), code = clean(input.code);
  const carrier = carriers.find((item) => item.id === provider);
  if (!carrier) return { error: "ກະລຸນາເລືອກຂົນສົ່ງ" };
  if (!name || name.length > 120) return { error: "ກະລຸນາປ້ອນຊື່ສາຂາ (ບໍ່ເກີນ 120 ຕົວອັກສອນ)" };
  if (code.length > 40) return { error: "ລະຫັດສາຂາຍາວເກີນໄປ" };
  const district = districts.get(clean(input.districtCode));
  if (!district) return { error: "ກະລຸນາເລືອກແຂວງ ແລະ ເມືອງ" };
  const village = checkVillage(input.villageCode, district.code, villages);
  if ("error" in village) return village;
  return {
    value: {
      company: carrier.company, branch_name: name, branch_code: provider === "bus" ? null : code || null,
      province: provinces.get(district.provinceId) || "", district: district.name,
      village: village.value?.name ?? null, village_code: village.value?.code ?? null, is_active: input.isActive !== false,
    },
  };
}

/** Imported branches belong to the carrier: only their village and visibility can be set here. */
export function validateImportedChange(row: Pick<ManagedBranchRow, "province" | "district">, input: Partial<Record<keyof BranchInput, unknown>>, villages: Villages) {
  const village = checkVillage(input.villageCode, resolveLaosDistrict(row.province, row.district)?.code ?? "", villages);
  if ("error" in village) return village;
  return { value: { village_code: village.value?.code ?? null, is_active: input.isActive !== false } };
}

function checkVillage(input: unknown, districtCode: string, villages: Villages): { error: string } | { value: LaosVillage | null } {
  const code = clean(input);
  if (!code) return { value: null };
  const village = villages.get(districtCode)?.find((item) => item.code === code);
  return village ? { value: village } : { error: "ບ້ານບໍ່ຢູ່ໃນເມືອງທີ່ເລືອກ" };
}
