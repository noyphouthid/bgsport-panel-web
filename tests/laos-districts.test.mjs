import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import ts from "typescript";
import * as provinces from "../lib/laos-provinces.ts";

const source = readFileSync(new URL("../lib/laos-districts.ts", import.meta.url), "utf8");
const { outputText } = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } });
const compiled = { exports: {} };
new Function("require", "module", "exports", outputText)((name) => {
  assert.equal(name, "@/lib/laos-provinces");
  return provinces;
}, compiled, compiled.exports);
const { LAOS_DISTRICTS, districtKey, resolveLaosDistrict, canonicalLaosLocation } = compiled.exports;
const code = (province, district) => resolveLaosDistrict(province, district)?.code ?? null;

test("all 148 districts are unique and no names or aliases collide within a province", () => {
  assert.equal(LAOS_DISTRICTS.length, 148);
  assert.equal(new Set(LAOS_DISTRICTS.map((d) => d.code)).size, 148);
  assert.equal(new Set(LAOS_DISTRICTS.map((d) => d.provinceId)).size, 18);
  const owners = new Map();
  for (const d of LAOS_DISTRICTS) for (const name of [d.name, ...(d.aliases ?? [])]) {
    const key = `${d.provinceId}|${districtKey(name)}`;
    assert.ok(districtKey(name), name);
    assert.equal(owners.get(key) ?? d.code, d.code, `${name} collides`);
    owners.set(key, d.code);
    assert.equal(code(d.provinceId, name), d.code);
  }
});

test("spelling variants of one district share one code", () => {
  for (const name of ["ສີໂຄດຕະບອງ", "ສິໂຄດຕະບອງ", "ເມືອງ ສີໂຄດ", "ສີໂຄດ ຕະບອງ", "ສີໂຄດຕະບອ່ງ"]) assert.equal(code("ນະຄອນຫລວງວຽງຈັນ", name), "0102", name);
  for (const name of ["ຫລວງພະບາງ", "ນະຄອນ ຫຼວງພະບາງ", "ເມຶອງ ຫຼວງພະບາງ"]) assert.equal(code("ຫຼວງພະບາງ", name), "0601", name);
  for (const name of ["ນະຄອນໄກສອນ", "ນະຄອນ ໄກສອນພົມວິຫານ", "นะคอนไกสอน"]) assert.equal(code("ສະຫວັນນະເຂດ", name), "1301", name);
  for (const name of ["ຫລວງນ້ຳທາ", "ຫຼວງນໍ້າທາ", "ຫຼວງນຳ້ທາ"]) assert.equal(code("ຫຼວງນ້ຳທາ", name), "0301", name);
  assert.equal(code("ຈຳປາສັກ", "\u200bນະຄອນ ປາກເຊ"), "1601");
  assert.equal(code("ບໍລິຄຳໄຊ", "ຄຳເກີດ (ຫລັກ20)"), "1105");
});

test("shared names need a province; contradictions and junk stay unresolved", () => {
  assert.equal(code("ຫຼວງພະບາງ", "ໂພນທອງ"), "0612");
  assert.equal(code("ຈຳປາສັກ", "ໂພນທອງ"), "1606");
  assert.equal(code("", "ໂພນທອງ"), null);
  assert.equal(code("ນະຄອນຫຼວງວຽງຈັນ", "ວັງວຽງ"), null);
  for (const value of ['"', ",", "ແລະ", "", null, "ເມືອງ"]) assert.equal(code("ຫຼວງພະບາງ", value), null);
  assert.equal(code("จังหวัดหนองคาย", "ເມືອງ ໄຊເສດຖາ"), null);
});

test("canonical location keeps unknown text and repairs an unusable province", () => {
  assert.deepEqual(canonicalLaosLocation("ນວ", "ໄຊທານີ"), { province: "ນະຄອນຫຼວງວຽງຈັນ", district: "ໄຊທານີ", districtCode: "0106" });
  assert.deepEqual(canonicalLaosLocation("Kunming", "x"), { province: "Kunming", district: "x", districtCode: null });
  assert.deepEqual(canonicalLaosLocation("ບໍແກ້ວ", "ປະຕູໂຂງ"), { province: "ບໍ່ແກ້ວ", district: "ປະຕູໂຂງ", districtCode: null });
});
