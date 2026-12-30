import { validateBranchInput, type BranchValues, type ManagedBranchRow } from "@/lib/branch-settings";
import { resolveLaosDistrict } from "@/lib/laos-districts";
import { matchLaosVillage, type LaosVillage } from "@/lib/laos-villages";
import type { Carrier } from "@/lib/transport-branches";

export const IMPORT_LIMIT = 3000;
export const IMPORT_HEADERS = { name: "ຊື່ສາຂາ", code: "ລະຫັດສາຂາ", province: "ແຂວງ", district: "ເມືອງ", village: "ບ້ານ" } as const;
type Field = keyof typeof IMPORT_HEADERS;
const FIELDS = Object.keys(IMPORT_HEADERS) as Field[];
const ALIASES: Record<Field, string[]> = {
  name: ["branch_name", "name", "ຊື່"], code: ["branch_code", "code", "ລະຫັດ"], province: ["province"], district: ["district"], village: ["village"],
};
export type ImportRow = Record<Field, string> & { line: number };
export type ImportStatus = "new" | "update" | "same" | "exists" | "error";
export type PlannedRow = ImportRow & { status: ImportStatus; message: string };
export type BranchWrite = BranchValues & { id: string | null };

const clean = (value: unknown) => String(value ?? "").normalize("NFC").replace(/[\u200b-\u200d\ufeff]/g, "").replace(/\s+/g, " ").trim();
const headerKey = (value: unknown) => clean(value).normalize("NFKC").toLowerCase().replace(/[\s*_:]/g, "");
const fieldOf = new Map(FIELDS.flatMap((field) => [IMPORT_HEADERS[field], ...ALIASES[field]].map((label) => [headerKey(label), field] as const)));

/** Finds the header row, then reads every row under it. `line` is the row number shown in Excel. */
export function readBranchSheet(sheet: readonly (readonly unknown[])[]): { error: string } | { rows: ImportRow[] } {
  for (const [index, header] of sheet.slice(0, 10).entries()) {
    const columns = new Map<Field, number>();
    header.forEach((cell, column) => { const field = fieldOf.get(headerKey(cell)); if (field && !columns.has(field)) columns.set(field, column); });
    if (!columns.has("name") || !columns.has("district")) continue;
    const rows = sheet.slice(index + 1).map((cells, offset) => ({
      line: index + offset + 2,
      ...(Object.fromEntries(FIELDS.map((field) => [field, clean(cells[columns.get(field) ?? -1])])) as Record<Field, string>),
    })).filter((row) => FIELDS.some((field) => row[field]));
    if (!rows.length) return { error: "ບໍ່ມີຂໍ້ມູນສາຂາໃນໄຟລ໌" };
    if (rows.length > IMPORT_LIMIT) return { error: `ນຳເຂົ້າໄດ້ບໍ່ເກີນ ${IMPORT_LIMIT.toLocaleString()} ແຖວຕໍ່ຄັ້ງ` };
    return { rows };
  }
  return { error: `ບໍ່ພົບຫົວຖັນ "${IMPORT_HEADERS.name}" ແລະ "${IMPORT_HEADERS.district}" ກະລຸນາໃຊ້ Template` };
}

const codeKey = (value: string | null) => clean(value).toLowerCase();
const placeKey = (name: string, districtCode: string) => `${clean(name).toLowerCase()}|${districtCode}`;

/**
 * Compares the file with the carrier's saved branches. A branch matches by code,
 * else by name and district. Blank cells never erase saved details, and branches
 * that came from the carrier's own directory are left as they are.
 */
export function planBranchImport(rows: readonly ImportRow[], existing: readonly ManagedBranchRow[], carrier: Carrier, villages: ReadonlyMap<string, readonly LaosVillage[]>) {
  const byCode = new Map<string, ManagedBranchRow[]>(), byPlace = new Map<string, ManagedBranchRow[]>();
  const put = (map: Map<string, ManagedBranchRow[]>, key: string, row: ManagedBranchRow) => map.set(key, [...(map.get(key) ?? []), row]);
  const districtOf = (row: ManagedBranchRow) => resolveLaosDistrict(row.province, row.district)?.code ?? "";
  for (const row of existing) {
    if (codeKey(row.branch_code)) put(byCode, codeKey(row.branch_code), row);
    put(byPlace, placeKey(row.branch_name, districtOf(row)), row);
  }
  const seen = new Map<string, number>(), touched = new Map<string, number>();
  const writes: BranchWrite[] = [];

  const plan = (row: ImportRow): { status: ImportStatus; message: string } => {
    const error = (message: string) => ({ status: "error" as const, message });
    const code = carrier.id === "bus" ? "" : row.code;
    if (!row.name) return error("ບໍ່ມີຊື່ສາຂາ");
    const district = resolveLaosDistrict(row.province, row.district);
    if (!district) return error("ບໍ່ຮູ້ຈັກແຂວງ ຫຼືເມືອງນີ້ ກະລຸນາກວດຕາມລາຍຊື່ໃນ Template");
    const village = row.village ? matchLaosVillage(villages.get(district.code) ?? [], row.village) : null;
    const checked = validateBranchInput({ provider: carrier.id, name: row.name, code, districtCode: district.code, villageCode: village?.code ?? "", isActive: true }, villages, [carrier]);
    if ("error" in checked) return error(checked.error);
    const value: BranchValues = { ...checked.value, village: village?.name ?? (row.village || null) };

    const place = placeKey(row.name, district.code);
    const keys = [`place|${place}`, ...(code ? [`code|${codeKey(code)}`] : [])];
    const earlier = keys.map((key) => seen.get(key)).find((line) => line !== undefined);
    if (earlier !== undefined) return error(`ຊ້ຳກັບແຖວ ${earlier}`);
    for (const key of keys) seen.set(key, row.line);

    const samePlace = byPlace.get(place) ?? [];
    let matches = code ? byCode.get(codeKey(code)) ?? [] : [];
    if (matches.length > 1) {
      matches = matches.filter((item) => samePlace.includes(item));
      if (matches.length !== 1) return error("ມີຫຼາຍສາຂາໃຊ້ລະຫັດນີ້");
    }
    if (!matches.length) matches = samePlace;
    if (matches.length > 1) return error("ມີຫຼາຍສາຂາໃຊ້ຊື່ນີ້ໃນເມືອງດຽວກັນ");
    const saved = matches[0];
    const note = row.village && !village ? "ບໍ່ພົບບ້ານນີ້ໃນລາຍຊື່ທາງການ ຈະບັນທຶກຕາມທີ່ພິມ" : "";
    if (!saved) {
      writes.push({ ...value, id: null });
      return { status: "new", message: note };
    }
    if (touched.has(saved.id)) return error(`ເປັນສາຂາດຽວກັບແຖວ ${touched.get(saved.id)}`);
    touched.set(saved.id, row.line);
    if (!saved.is_custom) return { status: "exists", message: "ມີໃນລາຍຊື່ຂອງຂົນສົ່ງຢູ່ແລ້ວ ຈຶ່ງບໍ່ປ່ຽນ" };
    if (samePlace.some((item) => item.id !== saved.id)) return error("ມີສາຂາອື່ນໃຊ້ຊື່ນີ້ໃນເມືອງດຽວກັນ");
    value.is_active = saved.is_active;
    value.branch_code ||= saved.branch_code;
    if (!row.village && districtOf(saved) === district.code) Object.assign(value, { village: saved.village, village_code: saved.village_code });
    const changed = (["branch_name", "branch_code", "province", "district", "village", "village_code"] as const).some((key) => (value[key] ?? null) !== (saved[key] ?? null));
    if (!changed) return { status: "same", message: "" };
    writes.push({ ...value, id: saved.id });
    return { status: "update", message: note };
  };
  const planned: PlannedRow[] = rows.map((row) => ({ ...row, ...plan(row) }));
  return { planned, writes };
}
