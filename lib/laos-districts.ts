import { resolveLaosProvince, type LaosProvinceId } from "@/lib/laos-provinces";

// Official districts from github.com/tibeemts/laos_province_district_village (v2.1).
// `code` is the official district code. Aliases are reviewed names and typos
// found in our bills and carrier directories; spelling variants that
// districtKey() already folds (ຫລ/ຫຼ, tone marks, ິ/ີ …) need no alias.
export const LAOS_DISTRICTS: readonly {
  code: string;
  provinceId: LaosProvinceId;
  name: string;
  aliases?: readonly string[];
}[] = [
  { code: "0101", provinceId: "LAVT", name: "ຈັນທະບູລີ" },
  { code: "0102", provinceId: "LAVT", name: "ສີໂຄດຕະບອງ", aliases: ["ສີໂຄດ", "ສີໂຄດຈະບອງ"] },
  { code: "0103", provinceId: "LAVT", name: "ໄຊເສດຖາ", aliases: ["ໄຊເສດ", "ໄຊເຊດຖາ"] },
  { code: "0104", provinceId: "LAVT", name: "ສີສັດຕະນາກ", aliases: ["ສີສັດຕະນາດ", "ສີສັດຕະນະ"] },
  { code: "0105", provinceId: "LAVT", name: "ນາຊາຍທອງ", aliases: ["ນາຊຊາຍທອງ"] },
  { code: "0106", provinceId: "LAVT", name: "ໄຊທານີ", aliases: ["ໄຊຖານີ"] },
  { code: "0107", provinceId: "LAVT", name: "ຫາດຊາຍຟອງ", aliases: ["ຫາຍຊາຍຟອງ"] },
  { code: "0108", provinceId: "LAVT", name: "ສັງທອງ" },
  { code: "0109", provinceId: "LAVT", name: "ປາກງື່ມ" },
  { code: "0201", provinceId: "LAPH", name: "ຜົ້ງສາລີ" },
  { code: "0202", provinceId: "LAPH", name: "ໃໝ່" },
  { code: "0203", provinceId: "LAPH", name: "ຂວາ" },
  { code: "0204", provinceId: "LAPH", name: "ສຳພັນ" },
  { code: "0205", provinceId: "LAPH", name: "ບຸນເໜືອ", aliases: ["ບຸນເໝືອ"] },
  { code: "0206", provinceId: "LAPH", name: "ຍອດອູ", aliases: ["ອດອູ"] },
  { code: "0207", provinceId: "LAPH", name: "ບຸນໃຕ້" },
  { code: "0301", provinceId: "LALM", name: "ນ້ຳທາ", aliases: ["ຫຼວງນ້ຳທາ"] },
  { code: "0302", provinceId: "LALM", name: "ສິງ" },
  { code: "0303", provinceId: "LALM", name: "ລອງ" },
  { code: "0304", provinceId: "LALM", name: "ວຽງພູຄາ" },
  { code: "0305", provinceId: "LALM", name: "ນາແລ" },
  { code: "0401", provinceId: "LAOU", name: "ໄຊ" },
  { code: "0402", provinceId: "LAOU", name: "ຫຼາ" },
  { code: "0403", provinceId: "LAOU", name: "ນາໝໍ້" },
  { code: "0404", provinceId: "LAOU", name: "ງາ" },
  { code: "0405", provinceId: "LAOU", name: "ແບງ" },
  { code: "0406", provinceId: "LAOU", name: "ຮຸນ" },
  { code: "0407", provinceId: "LAOU", name: "ປາກແບງ" },
  { code: "0501", provinceId: "LABK", name: "ຫ້ວຍຊາຍ" },
  { code: "0502", provinceId: "LABK", name: "ຕົ້ນເຜິ້ງ", aliases: ["ຕົ້ນເຜີ້"] },
  { code: "0503", provinceId: "LABK", name: "ເມິງ" },
  { code: "0504", provinceId: "LABK", name: "ຜາອຸດົມ" },
  { code: "0505", provinceId: "LABK", name: "ປາກທາ" },
  { code: "0601", provinceId: "LALP", name: "ຫຼວງພະບາງ" },
  { code: "0602", provinceId: "LALP", name: "ຊຽງເງິນ" },
  { code: "0603", provinceId: "LALP", name: "ນານ" },
  { code: "0604", provinceId: "LALP", name: "ປາກອູ" },
  { code: "0605", provinceId: "LALP", name: "ນ້ຳບາກ" },
  { code: "0606", provinceId: "LALP", name: "ງອຍ" },
  { code: "0607", provinceId: "LALP", name: "ປາກແຊງ" },
  { code: "0608", provinceId: "LALP", name: "ໂພນໄຊ" },
  { code: "0609", provinceId: "LALP", name: "ຈອມເພັດ" },
  { code: "0610", provinceId: "LALP", name: "ວຽງຄຳ" },
  { code: "0611", provinceId: "LALP", name: "ພູຄູນ" },
  { code: "0612", provinceId: "LALP", name: "ໂພນທອງ" },
  { code: "0701", provinceId: "LAHO", name: "ຊຳເໜືອ" },
  { code: "0702", provinceId: "LAHO", name: "ຊຽງຄໍ້" },
  { code: "0703", provinceId: "LAHO", name: "ຮ້ຽມ" },
  { code: "0704", provinceId: "LAHO", name: "ວຽງໄຊ" },
  { code: "0705", provinceId: "LAHO", name: "ຫົວເມືອງ" },
  { code: "0706", provinceId: "LAHO", name: "ຊຳໃຕ້" },
  { code: "0707", provinceId: "LAHO", name: "ສົບເບົາ" },
  { code: "0708", provinceId: "LAHO", name: "ແອດ" },
  { code: "0709", provinceId: "LAHO", name: "ກວັນ" },
  { code: "0710", provinceId: "LAHO", name: "ຊ່ອນ" },
  { code: "0801", provinceId: "LAXA", name: "ໄຊຍະບູລີ", aliases: ["ໄຊຍະ"] },
  { code: "0802", provinceId: "LAXA", name: "ຄອບ" },
  { code: "0803", provinceId: "LAXA", name: "ຫົງສາ" },
  { code: "0804", provinceId: "LAXA", name: "ເງິນ" },
  { code: "0805", provinceId: "LAXA", name: "ຊຽງຮ່ອນ" },
  { code: "0806", provinceId: "LAXA", name: "ພຽງ" },
  { code: "0807", provinceId: "LAXA", name: "ປາກລາຍ" },
  { code: "0808", provinceId: "LAXA", name: "ແກ່ນທ້າວ" },
  { code: "0809", provinceId: "LAXA", name: "ບໍ່ແຕນ" },
  { code: "0810", provinceId: "LAXA", name: "ທົ່ງມີໄຊ" },
  { code: "0811", provinceId: "LAXA", name: "ໄຊສະຖານ" },
  { code: "0901", provinceId: "LAXI", name: "ແປກ" },
  { code: "0902", provinceId: "LAXI", name: "ຄຳ" },
  { code: "0903", provinceId: "LAXI", name: "ໜອງແຮດ", aliases: ["ໜອງແຣດ"] },
  { code: "0904", provinceId: "LAXI", name: "ຄູນ" },
  { code: "0905", provinceId: "LAXI", name: "ໝອກໃໝ່", aliases: ["ໝອກ", "ໜອກໄມ"] },
  { code: "0906", provinceId: "LAXI", name: "ພູກູດ" },
  { code: "0907", provinceId: "LAXI", name: "ຜາໄຊ" },
  { code: "1001", provinceId: "LAVI", name: "ໂພນໂຮງ" },
  { code: "1002", provinceId: "LAVI", name: "ທຸລະຄົມ" },
  { code: "1003", provinceId: "LAVI", name: "ແກ້ວອຸດົມ" },
  { code: "1004", provinceId: "LAVI", name: "ກາສີ" },
  { code: "1005", provinceId: "LAVI", name: "ວັງວຽງ" },
  { code: "1006", provinceId: "LAVI", name: "ເຟືອງ" },
  { code: "1007", provinceId: "LAVI", name: "ຊະນະຄາມ", aliases: ["ຊະນະຄານ", "ຊະຮະຄາມ"] },
  { code: "1008", provinceId: "LAVI", name: "ແມດ" },
  { code: "1009", provinceId: "LAVI", name: "ວຽງຄຳ" },
  { code: "1010", provinceId: "LAVI", name: "ຫີນເຫີບ" },
  { code: "1013", provinceId: "LAVI", name: "ໝື່ນ", aliases: ["ໜື່ນ"] },
  { code: "1101", provinceId: "LABL", name: "ປາກຊັນ" },
  { code: "1102", provinceId: "LABL", name: "ທ່າພະບາດ" },
  { code: "1103", provinceId: "LABL", name: "ປາກກະດິງ" },
  { code: "1104", provinceId: "LABL", name: "ບໍລິຄັນ", aliases: ["ບໍຄັນ"] },
  { code: "1105", provinceId: "LABL", name: "ຄຳເກີດ" },
  { code: "1106", provinceId: "LABL", name: "ວຽງທອງ" },
  { code: "1107", provinceId: "LABL", name: "ໄຊຈຳພອນ" },
  { code: "1201", provinceId: "LAKH", name: "ທ່າແຂກ", aliases: ["ท่าแขก"] },
  { code: "1202", provinceId: "LAKH", name: "ມະຫາໄຊ" },
  { code: "1203", provinceId: "LAKH", name: "ໜອງບົກ", aliases: ["ໝອງບົກ"] },
  { code: "1204", provinceId: "LAKH", name: "ຫິນບູນ" },
  { code: "1205", provinceId: "LAKH", name: "ຍົມມະລາດ" },
  { code: "1206", provinceId: "LAKH", name: "ບົວລະພາ" },
  { code: "1207", provinceId: "LAKH", name: "ນາກາຍ" },
  { code: "1208", provinceId: "LAKH", name: "ເຊບັ້ງໄຟ" },
  { code: "1209", provinceId: "LAKH", name: "ໄຊບົວທອງ" },
  { code: "1210", provinceId: "LAKH", name: "ຄູນຄຳ" },
  { code: "1301", provinceId: "LASV", name: "ໄກສອນພົມວິຫານ", aliases: ["ໄກສອນ", "ໄດສອນ", "นะคอนไกสอน"] },
  { code: "1302", provinceId: "LASV", name: "ອຸທຸມພອນ" },
  { code: "1303", provinceId: "LASV", name: "ອາດສະພັງທອງ" },
  { code: "1304", provinceId: "LASV", name: "ພິນ" },
  { code: "1305", provinceId: "LASV", name: "ເຊໂປນ" },
  { code: "1306", provinceId: "LASV", name: "ໜອງ", aliases: ["ນອງ"] },
  { code: "1307", provinceId: "LASV", name: "ທ່າປາງທອງ", aliases: ["ທາພັງທອງ"] },
  { code: "1308", provinceId: "LASV", name: "ສອງຄອນ", aliases: ["ຊອງຄອນ"] },
  { code: "1309", provinceId: "LASV", name: "ຈຳພອນ" },
  { code: "1310", provinceId: "LASV", name: "ຊົນບູລີ" },
  { code: "1311", provinceId: "LASV", name: "ໄຊບູລີ" },
  { code: "1312", provinceId: "LASV", name: "ວິລະບູລີ", aliases: ["ວິລະ", "ວິລະບູ"] },
  { code: "1313", provinceId: "LASV", name: "ອາດສະພອນ" },
  { code: "1314", provinceId: "LASV", name: "ໄຊພູທອງ", aliases: ["ງໄຊພູທອງ"] },
  { code: "1315", provinceId: "LASV", name: "ພະລານໄຊ" },
  { code: "1401", provinceId: "LASL", name: "ສາລະວັນ" },
  { code: "1402", provinceId: "LASL", name: "ຕະໂອ້ຍ", aliases: ["ຕາໂອຍ"] },
  { code: "1403", provinceId: "LASL", name: "ຕຸ້ມລານ" },
  { code: "1404", provinceId: "LASL", name: "ລະຄອນເພັງ", aliases: ["ລະຄອນເພງ", "ລະຄອນເພັນ", "ລະຄອນເພັ"] },
  { code: "1405", provinceId: "LASL", name: "ວາປີ" },
  { code: "1406", provinceId: "LASL", name: "ຄົງເຊໂດນ", aliases: ["ໂຄງເຊໂດນ"] },
  { code: "1407", provinceId: "LASL", name: "ເລົ່າງາມ" },
  { code: "1408", provinceId: "LASL", name: "ສະໝ້ວຍ", aliases: ["ສະມ້ວຍ"] },
  { code: "1501", provinceId: "LAXE", name: "ລະມາມ" },
  { code: "1502", provinceId: "LAXE", name: "ກະເລິມ", aliases: ["ກະລືມ"] },
  { code: "1503", provinceId: "LAXE", name: "ດັກຈຶງ", aliases: ["ດາກຈຶງ"] },
  { code: "1504", provinceId: "LAXE", name: "ທ່າແຕງ" },
  { code: "1601", provinceId: "LACH", name: "ປາກເຊ" },
  { code: "1602", provinceId: "LACH", name: "ຊະນະສົມບູນ" },
  { code: "1603", provinceId: "LACH", name: "ບາຈຽງຈະເລີນສຸກ", aliases: ["ບາຈຽງ"] },
  { code: "1604", provinceId: "LACH", name: "ປາກຊ່ອງ" },
  { code: "1605", provinceId: "LACH", name: "ປະທຸມພອນ" },
  { code: "1606", provinceId: "LACH", name: "ໂພນທອງ" },
  { code: "1607", provinceId: "LACH", name: "ຈຳປາສັກ" },
  { code: "1608", provinceId: "LACH", name: "ສຸຂຸມາ", aliases: ["ສຸຂຸມມາ"] },
  { code: "1609", provinceId: "LACH", name: "ມູນລະປະໂມກ", aliases: ["ມຸນລະປາໂມກ"] },
  { code: "1610", provinceId: "LACH", name: "ໂຂງ" },
  { code: "1701", provinceId: "LAAT", name: "ໄຊເສດຖາ" },
  { code: "1702", provinceId: "LAAT", name: "ສາມັກຄີໄຊ", aliases: ["ສາມະຄີໄຊ"] },
  { code: "1703", provinceId: "LAAT", name: "ສະໜາມໄຊ" },
  { code: "1704", provinceId: "LAAT", name: "ຊານໄຊ" },
  { code: "1705", provinceId: "LAAT", name: "ພູວົງ" },
  { code: "1801", provinceId: "LAXS", name: "ອະນຸວົງ", aliases: ["ອານຸວົງ"] },
  { code: "1802", provinceId: "LAXS", name: "ທ່າໂທມ" },
  { code: "1803", provinceId: "LAXS", name: "ລ່ອງແຈ້ງ" },
  { code: "1804", provinceId: "LAXS", name: "ຮົ່ມ" },
  { code: "1805", provinceId: "LAXS", name: "ລ້ອງຊານ" },
];

export type LaosDistrict = (typeof LAOS_DISTRICTS)[number];

// Folds spelling differences only. NFKC writes ໜ/ໝ/ຳ as ຫນ/ຫມ/ໍາ, so both ways
// of typing them match.
export function foldLaoName(value: string) {
  return value.normalize("NFKC").toLowerCase()
    .replace(/\([^)]*\)?/g, "")
    .replace(/[\u200b-\u200d\ufeff\s._-]/g, "")
    .replace(/ເເ/g, "ແ")
    .replace(/[\u0ec8-\u0ecc]/g, "")
    .replace(/ຫ[ລຼ]/g, "ຫ")
    .replace(/ີ/g, "ິ").replace(/ື/g, "ຶ").replace(/ູ/g, "ຸ").replace(/ໃ/g, "ໄ").replace(/ຣ/g, "ລ")
    .replace(/([\u0eb1\u0eb4-\u0ebc\u0ecd])\1+/g, "$1");
}

// Tests check that no two districts of a province collide.
export function districtKey(value: string) {
  return foldLaoName(value).replace(/^(?:ເມຶອງ|ນະຄອນ)+/, "");
}

const byProvince = new Map<string, LaosDistrict>();
const byName = new Map<string, LaosDistrict | null>();
for (const district of LAOS_DISTRICTS) {
  for (const alias of [district.name, ...(district.aliases ?? [])]) {
    byProvince.set(`${district.provinceId}|${districtKey(alias)}`, district);
  }
  // A name shared by several provinces (ໂພນທອງ, ວຽງຄຳ, ໄຊເສດຖາ) is not usable alone.
  const key = districtKey(district.name);
  byName.set(key, byName.has(key) ? null : district);
}

/**
 * Links typed province/district text to the official district.
 * With a known province only its own districts match: a contradiction stays
 * unresolved. The province is inferred only when its text is unusable and the
 * district name exists once in the country.
 */
export function resolveLaosDistrict(
  provinceText: string | null | undefined,
  districtText: string | null | undefined,
): LaosDistrict | null {
  const key = districtKey(String(districtText || ""));
  if (!key) return null;
  const province = resolveLaosProvince(provinceText);
  return (province ? byProvince.get(`${province.id}|${key}`) : byName.get(key)) ?? null;
}

/** Official names when known; otherwise the original text, so nothing is hidden. */
export function canonicalLaosLocation(provinceText: string, districtText: string) {
  const district = resolveLaosDistrict(provinceText, districtText);
  const province = resolveLaosProvince(district?.provinceId ?? provinceText);
  return {
    province: province?.name ?? provinceText,
    district: district?.name ?? districtText,
    districtCode: district?.code ?? null,
  };
}
