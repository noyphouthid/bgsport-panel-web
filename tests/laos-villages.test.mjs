import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import ts from "typescript";
const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8");
function load(path, deps = {}) {
  const { outputText } = ts.transpileModule(read(path), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } });
  const compiled = { exports: {} };
  new Function("require", "module", "exports", outputText)((name) => { assert.ok(name in deps, name); return deps[name]; }, compiled, compiled.exports);
  return compiled.exports;
}
const provinces = load("../lib/laos-provinces.ts");
const districts = load("../lib/laos-districts.ts", { "@/lib/laos-provinces": provinces });
const lib = load("../lib/laos-villages.ts", { "@/lib/laos-districts": districts, "@/lib/laos-provinces": provinces });
const transport = load("../lib/transport-branches.ts", { "@/lib/laos-provinces": provinces, "@/lib/laos-districts": districts });
const shipping = load("../lib/shipping-branches.ts", { "@/lib/laos-districts": districts, "@/lib/laos-villages": lib, "@/lib/transport-branches": transport });
const all = lib.parseLaosVillages(JSON.parse(read("../lib/data/laos-villages.json")));
const v = (code, name, lat = null, lon = null) => ({ code, name, districtCode: "0106", lat, lon });

test("the village file holds 8,509 unique villages in the 148 known districts", () => {
  const rows = [...all.values()].flat();
  assert.equal(rows.length, 8509);
  assert.equal(new Set(rows.map((row) => row.code)).size, 8509);
  assert.deepEqual([...all.keys()].sort(), districts.LAOS_DISTRICTS.map((d) => d.code).sort());
  assert.ok(rows.every((row) => /^\d{7}$/.test(row.code) && row.name && (row.lat === null || (row.lat > 13 && row.lat < 23 && row.lon > 100 && row.lon < 108))));
});

test("equal names match; similar names need GPS that agrees", () => {
  const rows = [v("1", "ນາໄຊ", 18, 102.6), v("2", "ໂພນປ່າເປົ້າ", 18.1, 102.7), v("3", "ຫ້ວຍຫົງ", 18.2, 102.6)];
  const match = (name, lat = null, lon = null) => lib.matchLaosVillage(rows, name, { lat, lon })?.code ?? null;
  assert.equal(match("ບ້ານ ນາໄຊ"), "1");
  assert.equal(match("ບາ້ນຫ້ວຍຫົງ2"), "3", "a numbered branch belongs to the village");
  assert.equal(match("ນາໄພ"), null, "one letter apart is another village");
  assert.equal(match("ນາໄພ", 19, 103), null);
  assert.equal(match("ໂພນປາເປົາະ", 18.1, 102.701), "2");
  assert.equal(match(""), null);
});

test("two villages with one name are told apart by GPS or left unmatched", () => {
  const rows = [v("1", "ໂພນໄຊ", 18, 102.6), v("2", "ໂພນໄຊ", 18.5, 102.9)];
  assert.equal(lib.matchLaosVillage(rows, "ໂພນໄຊ"), null);
  assert.equal(lib.matchLaosVillage(rows, "ໂພນໄຊ", { lat: 18.49, lon: 102.9 }).code, "2");
});

test("each carrier's own village field is used, and wrong GPS is not trusted", () => {
  const place = { province: "ນະຄອນຫຼວງວຽງຈັນ", district: "ໄຊທານີ" };
  const dongdok = all.get("0106").find((row) => row.name === "ດົງໂດກ");
  assert.equal(shipping.locateBranch("anousith", { ...place, village: "ບ້ານ ດົງໂດກ" }, all).villageCode, dongdok.code);
  assert.equal(shipping.locateBranch("unitel", { ...place, address: "x, ດົງໂດກ, ໄຊທານີ, ນະຄອນຫຼວງ ວຽງຈັນ, Laos" }, all).villageCode, dongdok.code);
  const bad = shipping.locateBranch("hal", { ...place, village: "ບໍ່ມີຊື່ນີ້ແທ້ໆ", latitude: 14, longitude: 106 }, all);
  assert.deepEqual(bad, { districtCode: "0106", villageCode: null, lat: null, lon: null });
  assert.deepEqual(shipping.locateBranch("hal", { province: "Kunming", district: "x", village: "y" }, all), { districtCode: null, villageCode: null, lat: null, lon: null });
});

test("branches rank by village, distance, district, then the rest", () => {
  const village = v("0106001", "A", 18, 102.6);
  const b = (id, extra) => ({ id, districtCode: "0106", villageCode: null, lat: null, lon: null, ...extra });
  const ranked = lib.rankBranches([b("other", { districtCode: "0601" }), b("district"), b("far", { lat: 18.3, lon: 102.6 }), b("near", { lat: 18.01, lon: 102.6 }), b("same", { villageCode: village.code })], "0106", village);
  assert.deepEqual(ranked.map((row) => row.branch.id), ["same", "near", "far", "district", "other"]);
  assert.ok(Math.abs(ranked[1].km - 1.1) < 0.1);
});

test("village search ignores spelling differences and can narrow by district", () => {
  const names = new Map(districts.LAOS_DISTRICTS.map((d) => [d.code, d.name]));
  const entries = lib.buildVillageSearch(all, (code) => names.get(code));
  assert.equal(lib.searchVillages(entries, "ບ້ານ ດົງໂດກ ໄຊທານີ")[0].name, "ດົງໂດກ");
  const narrowed = lib.searchVillages(entries, "ໂພນໄຊ ປາກເຊ");
  assert.ok(narrowed.every((row) => row.districtCode === "1601" || row.name.includes("ປາກເຊ")));
  assert.deepEqual(lib.searchVillages(entries, "  "), []);
  for (const query of ["ໄຊທານີ ດົງໂດກ", "ດົງໂດກ ເມືອງໄຊທານີ", "ບ້ານ ດົງໂດກ ເມືອງ ໄຊທານີ"]) assert.equal(lib.searchVillages(entries, query)[0]?.code, "0106039", query);
});

test("districts are found by name, with or without the word for district or a province", () => {
  const found = (query) => lib.searchDistricts(query).map((district) => district.code);
  for (const query of ["ໄຊທານີ", "ເມືອງໄຊທານີ", "ເມືອງ ໄຊທານີ", "ໄຊທານີ ວຽງຈັນ"]) assert.equal(found(query)[0], "0106", query);
  const shared = districts.LAOS_DISTRICTS.filter((district) => district.name === "ວຽງຄຳ").map((district) => district.code);
  assert.ok(shared.length > 1 && shared.every((code) => found("ວຽງຄຳ").includes(code)));
  assert.equal(found("ວຽງຄຳ ຫຼວງພະບາງ").length, 1);
  for (const query of ["", " ", "ເມືອງ", "ດົງໂດກ ໄຊທານີ", "zzz"]) assert.deepEqual(found(query), [], query);
});
