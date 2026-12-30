import { branchProviderForTransporter, type Carrier } from "@/lib/transport-branches";
import { canonicalLaosLocation, LAOS_DISTRICTS, resolveLaosDistrict } from "@/lib/laos-districts";
import { LAOS_PROVINCES } from "@/lib/laos-provinces";

export const DELIVERY_LOCATION_MIGRATION = "20270102_delivery_location_corrections.sql";

export type LocationCorrection = { match_key: string; district_code: string; updated_by_name: string | null; updated_at: string };
export type LocationCorrectionInput =
  | { kind: "text"; province: string; district: string; code: string }
  | { kind: "bill"; requestId: string; code: string };

/** One transport delivery, as sent to the review page. */
export type LocationBill = {
  id: string;
  requestNo: string;
  orderCode: string;
  scheduledAt: string | null;
  branch: string;
  carriers: string[];
  province: string;
  district: string;
  /** District of the carrier branch written on the bill, when it is known. */
  branchCode: string | null;
};

const districtByCode = new Map(LAOS_DISTRICTS.map((district) => [district.code, district]));
const provinceNames = new Map<string, string>(LAOS_PROVINCES.map((province) => [province.id, province.name]));
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function cleanLocationText(value: string | null | undefined) {
  return String(value || "").normalize("NFC").replace(/[\u200b-\u200d\ufeff]/g, "").replace(/\s+/g, " ").trim();
}

export const billKey = (requestId: string) => `bill:${requestId.toLowerCase()}`;
export const textKey = (province: string | null | undefined, district: string | null | undefined) =>
  `text:${JSON.stringify([cleanLocationText(province), cleanLocationText(district)])}`;

/** Text such as `"` or "" says nothing, so each bill has to be corrected on its own. */
export const canCorrectByText = (district: string | null | undefined) => /\p{L}/u.test(cleanLocationText(district));

export function describeDistrict(code: string | null | undefined) {
  const district = code ? districtByCode.get(code) : undefined;
  return district ? { code: district.code, district: district.name, provinceId: district.provinceId, province: provinceNames.get(district.provinceId) || "" } : null;
}

export const correctionCodes = (rows: readonly Pick<LocationCorrection, "match_key" | "district_code">[]) =>
  new Map(rows.map((row) => [row.match_key, row.district_code]));

/** Bill correction, then text correction, then the automatic match, then the original text. */
export function resolveDeliveryLocation(
  row: { id: string; province: string | null | undefined; district: string | null | undefined },
  codes: ReadonlyMap<string, string>,
  fallback: { province: string; district: string } = { province: cleanLocationText(row.province), district: cleanLocationText(row.district) },
) {
  const corrected = describeDistrict(codes.get(billKey(row.id))) ?? describeDistrict(codes.get(textKey(row.province, row.district)));
  if (corrected) return { province: corrected.province, district: corrected.district, districtCode: corrected.code as string | null };
  return canonicalLaosLocation(fallback.province, fallback.district);
}

export function validateLocationCorrections(value: unknown):
  | { error: string }
  | { rows: { match_key: string; request_id: string | null; province_text: string | null; district_text: string | null; district_code: string }[] } {
  if (!Array.isArray(value) || !value.length || value.length > 500) return { error: "ຂໍ້ມູນບໍ່ຖືກຕ້ອງ" };
  const rows = new Map<string, { match_key: string; request_id: string | null; province_text: string | null; district_text: string | null; district_code: string }>();
  for (const item of value) {
    if (!item || typeof item !== "object") return { error: "ຂໍ້ມູນບໍ່ຖືກຕ້ອງ" };
    const code = String(item.code ?? "");
    if (!districtByCode.has(code)) return { error: "ກະລຸນາເລືອກເມືອງທີ່ຖືກຕ້ອງ" };
    if (item.kind === "bill" && UUID.test(String(item.requestId ?? ""))) {
      const id = String(item.requestId).toLowerCase();
      rows.set(billKey(id), { match_key: billKey(id), request_id: id, province_text: null, district_text: null, district_code: code });
    } else if (item.kind === "text" && typeof item.province === "string" && typeof item.district === "string" && item.province.length + item.district.length <= 500) {
      if (!canCorrectByText(item.district)) return { error: "ຂໍ້ຄວາມນີ້ບໍ່ມີຊື່ເມືອງ ກະລຸນາແກ້ເທື່ອລະບິນ" };
      const key = textKey(item.province, item.district);
      rows.set(key, { match_key: key, request_id: null, province_text: cleanLocationText(item.province), district_text: cleanLocationText(item.district), district_code: code });
    } else return { error: "ຂໍ້ມູນບໍ່ຖືກຕ້ອງ" };
  }
  return { rows: [...rows.values()] };
}

type BranchRow = { company: string; branch_code: string | null; branch_name: string; province: string | null; district: string | null };

/** Finds the district of the carrier branch on a bill, also for carriers the shop added. Ambiguous branches give no answer. */
export function buildBranchDistrictLookup(branches: readonly BranchRow[], shopCarriers: readonly Pick<Carrier, "company" | "transporter">[] = []) {
  const shopCompany = new Map(shopCarriers.map((carrier) => [carrier.transporter, carrier.company.toLowerCase()]));
  const index = new Map<string, string | null>();
  const add = (key: string, code: string) => index.set(key, index.has(key) && index.get(key) !== code ? null : code);
  for (const branch of branches) {
    const code = resolveLaosDistrict(branch.province, branch.district)?.code;
    if (!code) continue;
    const company = branch.company.toLowerCase();
    if (branch.branch_code) add(`${company}|code|${branch.branch_code.trim()}`, code);
    add(`${company}|name|${cleanLocationText(branch.branch_name)}`, code);
  }
  return (carriers: readonly string[], branchCode: string | null | undefined, branchName: string | null | undefined) => {
    const company = carriers.length === 1 ? branchProviderForTransporter(carriers[0]) ?? shopCompany.get(carriers[0]) : null;
    if (!company) return null;
    return (branchCode && index.get(`${company}|code|${branchCode.trim()}`)) || index.get(`${company}|name|${cleanLocationText(branchName)}`) || null;
  };
}

export type LocationStatus = "unresolved" | "conflict" | "adjusted" | "exact" | "reviewed";
export type LocationGroup = {
  key: string;
  province: string;
  district: string;
  bills: LocationBill[];
  autoCode: string | null;
  textCode: string | null;
  /** Current district for the whole group: the text correction or the automatic match. */
  code: string | null;
  /** What the carrier branches say, when they all agree. */
  suggestedCode: string | null;
  status: LocationStatus;
  canCorrectByText: boolean;
};

const plainDistrict = (value: string) => cleanLocationText(value).replace(/^ເມືອງ\s*/, "");
const plainProvince = (value: string) => cleanLocationText(value).replace(/^ແຂວງ\s*/, "");

/** One group per distinct typed province/district pair. */
export function groupLocationBills(bills: readonly LocationBill[], codes: ReadonlyMap<string, string>): LocationGroup[] {
  const groups = new Map<string, LocationBill[]>();
  for (const bill of bills) {
    const key = textKey(bill.province, bill.district);
    const group = groups.get(key);
    if (group) group.push(bill);
    else groups.set(key, [bill]);
  }
  return [...groups].map(([key, rows]) => {
    const province = cleanLocationText(rows[0].province), district = cleanLocationText(rows[0].district);
    const autoCode = resolveLaosDistrict(province, district)?.code ?? null;
    const textCode = describeDistrict(codes.get(key))?.code ?? null;
    const code = textCode ?? autoCode;
    const suggestions = new Set(rows.map((bill) => bill.branchCode).filter(Boolean));
    const official = describeDistrict(autoCode);
    const open = rows.filter((bill) => !codes.has(billKey(bill.id)));
    const status: LocationStatus =
      textCode || !open.length ? "reviewed"
        : !autoCode ? "unresolved"
          : open.some((bill) => bill.branchCode && bill.branchCode !== autoCode) ? "conflict"
            : official && official.district === plainDistrict(district) && official.province === plainProvince(province) ? "exact"
              : "adjusted";
    return { key, province, district, bills: rows, autoCode, textCode, code, status, suggestedCode: suggestions.size === 1 ? [...suggestions][0] : null, canCorrectByText: canCorrectByText(district) };
  });
}
