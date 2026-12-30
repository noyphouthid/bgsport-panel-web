import { resolveLaosDistrict } from "@/lib/laos-districts";
import { resolveLaosProvince } from "@/lib/laos-provinces";

export const BRANCH_PROVIDERS = {
  hal: {
    company: "HAL",
    name: "HAL Express",
    transporter: "HAL Logistic",
    sourceUrl: "https://halexpress.la/branch",
  },
  anousith: {
    company: "ANOUSITH",
    name: "Anousith Express",
    transporter: "Anousith Express",
    sourceUrl: "https://app.anousith.express/branches",
  },
  unitel: {
    company: "UNITEL",
    name: "Unitel Logistic",
    transporter: "Unitel Logistic",
    sourceUrl: "https://unilogistic.besgroup.vn/lo/offices",
  },
  // No carrier directory: branches are added in /settings/shipping-branches.
  mixay: { company: "MIXAY", name: "Mixay Express", transporter: "Mixay Express", sourceUrl: "" },
  bus: { company: "BUS", name: "ລົດໂດຍສານ", transporter: "ລົດໂດຍສານ", sourceUrl: "" },
} as const;
/** A built-in key above, or the company key of a carrier added in settings. */
export type BranchProvider = string;
export type Carrier = {
  id: BranchProvider;
  /** Key in shipping_branches. */
  company: string;
  name: string;
  /** Text saved on bills. */
  transporter: string;
  sourceUrl: string;
  isActive: boolean;
  isCustom: boolean;
};
export const BUILTIN_CARRIERS: Carrier[] = Object.entries(BRANCH_PROVIDERS).map(([id, carrier]) => ({ id, ...carrier, isActive: true, isCustom: false }));
export type TransportBranch = {
  id: string;
  name: string;
  code: string;
  district: string;
  province: string;
  /** Official codes and position, when the imported directory links them. */
  districtCode?: string | null;
  villageCode?: string | null;
  /** Official village name, else the carrier's own text. */
  village?: string;
  lat?: number | null;
  lon?: number | null;
};
export type TransportBranchDirectory = {
  provider: BranchProvider;
  branches: TransportBranch[];
  fetchedAt: string;
  stale: boolean;
  sourceUrl: string;
  source?: "supabase";
};
export type TransportAddress = {
  branch: string;
  branchCode: string;
  city: string;
  province: string;
  village: string;
  villageCode: string;
  transporters: string[];
};
export function isBranchProvider(value: string): value is keyof typeof BRANCH_PROVIDERS {
  return Object.hasOwn(BRANCH_PROVIDERS, value);
}
export function branchProviderForTransporter(
  value: string,
): BranchProvider | null {
  if (value === "HAL Express") return "hal";
  const match = Object.entries(BRANCH_PROVIDERS).find(([, provider]) => provider.transporter === value);
  return match ? match[0] : null;
}
const record = (value: unknown): Record<string, unknown> =>
  value && typeof value === "object" ? (value as Record<string, unknown>) : {};
const text = (value: unknown) =>
  typeof value === "string"
    ? value.trim()
    : typeof value === "number"
      ? String(value)
      : "";

export function normalizeTransportBranches(
  provider: BranchProvider,
  rows: unknown,
): TransportBranch[] {
  if (!Array.isArray(rows))
    throw new Error("Invalid branch directory response");
  const branches = new Map<string, TransportBranch>();
  for (const value of rows) {
    const row = record(value);
    if (
      provider === "hal" &&
      (Number(row.status) !== 1 ||
        Number(row.is_hide || 0) !== 0 ||
        row.is_permanently_closed === true ||
        row.is_permanently_closed === 1 ||
        row.deleted_at)
    )
      continue;
    if (
      provider === "anousith" &&
      (Number(row.public) !== 1 || Number(row.isDeleted || 0) !== 0)
    )
      continue;
    const id = text(provider === "anousith" ? row.id_branch : row.id);
    const name = text(provider === "anousith" ? row.branch_name : row.name);
    if (!id || !name) continue;
    const rawProvince = text(
      provider === "unitel"
        ? row.province
        : provider === "hal"
          ? record(row.province).name
          : record(row.provinceID).provinceName,
    );
    const province = resolveLaosProvince(rawProvince);
    const rawDistrict = text(
      provider === "unitel"
        ? row.district
        : provider === "hal"
          ? record(row.district).name
          : row.districtName,
    );
    branches.set(id, {
      id,
      name,
      code: text(provider === "anousith" ? row.branch_code : row.code),
      // Without a Lao province (branches abroad) keep the carrier's own text.
      district:
        (province && resolveLaosDistrict(province.id, rawDistrict)?.name) ||
        rawDistrict.replace(/^ເມືອງ\s*/, ""),
      province: province?.name ?? rawProvince,
    });
  }
  return [...branches.values()].sort(
    (a, b) =>
      a.province.localeCompare(b.province, "lo") ||
      a.name.localeCompare(b.name, "lo"),
  );
}
export function addressForTransportBranch(
  transporter: string,
  branch: TransportBranch,
): TransportAddress {
  return {
    branch: branch.name,
    branchCode: branch.code,
    city: branch.district,
    province: branch.province,
    village: "",
    villageCode: "",
    transporters: [transporter],
  };
}

// Unitel publishes a formatted address ending in district, province, Laos.
// Match those exact trailing fields against its public geography directory;
// never guess a district from a village name, branch code or free-text address.
export function normalizeUnitelBranches(
  rows: unknown,
  provinces: unknown,
  districts: unknown,
): TransportBranch[] {
  if (
    !Array.isArray(rows) ||
    !Array.isArray(provinces) ||
    !Array.isArray(districts) ||
    !provinces.length ||
    !districts.length
  ) {
    throw new Error("Invalid Unitel geography directory");
  }
  const districtKey = (value: string) =>
    value
      .normalize("NFC")
      .replace(/^\s*ເມືອງ\s*/, "")
      .replace(/\s+/g, "")
      .replace(/ໍາ/g, "ຳ");
  const provinceById = new Map<string, { sourceId: string; name: string }>();
  for (const value of provinces) {
    const province = record(value);
    if (Number(province.status) !== 1 || province.countrycode !== "LA")
      continue;
    const canonical = resolveLaosProvince(text(province.name));
    if (canonical && text(province.id))
      provinceById.set(canonical.id, {
        sourceId: text(province.id),
        name: canonical.name,
      });
  }
  const districtByParentAndName = new Map<string, string>();
  for (const value of districts) {
    const district = record(value);
    if (Number(district.status) !== 1 || district.countrycode !== "LA")
      continue;
    const name = text(district.name);
    if (name && text(district.parentId))
      districtByParentAndName.set(
        `${text(district.parentId)}|${districtKey(name)}`,
        name,
      );
  }
  if (!provinceById.size || !districtByParentAndName.size)
    throw new Error("Invalid Unitel geography directory");
  return normalizeTransportBranches(
    "unitel",
    rows.map((value) => {
      const row = record(value);
      const parts = text(row.address)
        .split(",")
        .map((part) => part.trim());
      const candidate =
        parts.at(-1)?.toLowerCase() === "laos"
          ? resolveLaosProvince(parts.at(-2))
          : null;
      const province = candidate ? provinceById.get(candidate.id) : undefined;
      const district = province
        ? districtByParentAndName.get(
            `${province.sourceId}|${districtKey(parts.at(-3) || "")}`,
          ) || ""
        : "";
      const code = text(row.code);
      const name = text(row.name);
      return {
        id: row.id,
        code,
        name:
          code && name.startsWith(`${code} - `)
            ? name.slice(code.length + 3).trim()
            : name,
        district,
        province: province?.name || "",
      };
    }),
  );
}
