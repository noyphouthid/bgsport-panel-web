import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import ts from "typescript";
import * as provinces from "../lib/laos-provinces.ts";
const loaded = { "@/lib/laos-provinces": provinces };
function compile(name) {
  const { outputText } = ts.transpileModule(readFileSync(new URL(`../lib/${name}.ts`, import.meta.url), "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } });
  const compiled = { exports: {} };
  new Function("require", "module", "exports", outputText)((id) => { assert.ok(id in loaded, id); return loaded[id]; }, compiled, compiled.exports);
  return (loaded[`@/lib/${name}`] = compiled.exports);
}
compile("laos-districts");
const { parseLaosVillages } = compile("laos-villages");
compile("transport-branches"); compile("shipping-branches");
const { toManagedBranch, validateBranchInput, validateImportedChange } = compile("branch-settings");
const villages = parseLaosVillages(JSON.parse(readFileSync(new URL("../lib/data/laos-villages.json", import.meta.url), "utf8")));
const input = { provider: "bus", name: "  ສະຖານີ  ໃຕ້ ", code: "X", districtCode: "0106", villageCode: "0106039", isActive: true };

test("a new branch stores official names, and a bus branch never has a code", () => {
  const { value } = validateBranchInput(input, villages);
  assert.deepEqual(value, { company: "BUS", branch_name: "ສະຖານີ ໃຕ້", branch_code: null, province: "ນະຄອນຫຼວງວຽງຈັນ", district: "ໄຊທານີ", village: "ດົງໂດກ", village_code: "0106039", is_active: true });
  assert.equal(validateBranchInput({ ...input, provider: "mixay", villageCode: "" }, villages).value.branch_code, "X");
});

test("bad carriers, names, districts and villages of another district are refused", () => {
  for (const change of [{ provider: "toString" }, { provider: "dhl" }, { name: " " }, { name: "x".repeat(121) }, { code: "x".repeat(41) }, { districtCode: "9999" }, { villageCode: "0601001" }, { name: 5 }])
    assert.ok(validateBranchInput({ ...input, ...change }, villages).error, JSON.stringify(change));
});

test("imported branches accept only a village of their own district and visibility", () => {
  const row = { province: "ນະຄອນຫຼວງວຽງຈັນ", district: "ໄຊທານີ" };
  assert.deepEqual(validateImportedChange(row, { ...input, isActive: false }, villages), { value: { village_code: "0106039", is_active: false } });
  assert.deepEqual(validateImportedChange(row, { ...input, villageCode: "" }, villages), { value: { village_code: null, is_active: true } });
  assert.ok(validateImportedChange(row, { ...input, villageCode: "0601001" }, villages).error);
  const managed = toManagedBranch({ id: "1", company: "HAL", branch_name: "A", branch_code: null, village: null, address: null, latitude: null, longitude: null, village_code: "0106039", is_custom: false, is_active: true, ...row }, villages);
  assert.deepEqual([managed.provider, managed.village, managed.villageChosen], ["hal", "ດົງໂດກ", true]);
});
