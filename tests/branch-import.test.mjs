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
const { BUILTIN_CARRIERS } = compile("transport-branches"); compile("shipping-branches");
const { toManagedBranch } = compile("branch-settings");
const { loadCarriers, mergeCarriers, validateCarrierName } = compile("shipping-carriers");
const { readBranchSheet, planBranchImport } = compile("branch-import");
const villages = parseLaosVillages(JSON.parse(readFileSync(new URL("../lib/data/laos-villages.json", import.meta.url), "utf8")));
const carriers = mergeCarriers([{ company: "MIXAY", name: "x", is_custom: false, is_active: false }, { company: "C-1", name: "DHL", is_custom: true, is_active: true }]);
const dhl = carriers.at(-1), bus = carriers.find((item) => item.id === "bus");
const row = (line, change = {}) => ({ line, name: `ສາຂາ ${line}`, code: "", province: "ນະຄອນຫຼວງວຽງຈັນ", district: "ໄຊທານີ", village: "", ...change });
const saved = (id, change = {}) => ({ id, company: "C-1", branch_name: "ດົງໂດກ", branch_code: "D1", province: "ນະຄອນຫຼວງວຽງຈັນ", district: "ໄຊທານີ", village: "ດົງໂດກ", address: null, latitude: null, longitude: null, village_code: "0106039", is_custom: true, is_active: false, ...change });
const plan = (rows, existing = [], carrier = dhl) => planBranchImport(rows, existing, carrier, villages);
const statuses = (result) => result.planned.map((item) => item.status);

test("built-in carriers keep their names and can be hidden; added ones follow", async () => {
  assert.equal(carriers.find((item) => item.id === "mixay").name, "Mixay Express");
  assert.equal(carriers.find((item) => item.id === "mixay").isActive, false);
  assert.deepEqual([dhl.id, dhl.transporter, dhl.isCustom], ["C-1", "DHL", true]);
  const client = (result) => ({ from: () => ({ select: () => ({ order: () => ({ returns: async () => result }) }) }) });
  assert.deepEqual(await loadCarriers(client({ error: { code: "PGRST205" } })), { carriers: BUILTIN_CARRIERS, ready: false });
  await assert.rejects(loadCarriers(client({ error: { code: "500" } })));
  assert.equal(toManagedBranch(saved("1"), villages).provider, "C-1");
});

test("carrier names are cleaned, unique and safe in a list", () => {
  assert.deepEqual(validateCarrierName("  J&T   Express ", carriers), { value: "J&T Express" });
  for (const name of ["", " ", 5, "x".repeat(61), "a,b", "{a}", "dhl", "hal logistic", "HAL Express", "ລົດໂດຍສານ"]) assert.ok(validateCarrierName(name, carriers).error, String(name));
  assert.deepEqual(validateCarrierName("Dhl", carriers, "C-1"), { value: "Dhl" });
});

test("the sheet is read by its headers, in any order, with Excel line numbers", () => {
  const { rows } = readBranchSheet([["ລາຍຊື່"], ["ເມືອງ", "ຊື່ສາຂາ *", "x", "Province", "ລະຫັດສາຂາ"], ["ໄຊທານີ", " ດົງ  ໂດກ ", "", "ນະຄອນຫຼວງ", "007"], ["", "", "", "", ""], ["ໄຊທານີ", "B"]]);
  assert.deepEqual(rows, [{ line: 3, name: "ດົງ ໂດກ", code: "007", province: "ນະຄອນຫຼວງ", district: "ໄຊທານີ", village: "" }, { line: 5, name: "B", code: "", province: "", district: "ໄຊທານີ", village: "" }]);
  for (const sheet of [[], [["a"]], [["ຊື່ສາຂາ", "ເມືອງ"]], [["ຊື່ສາຂາ", "ເມືອງ"], ...Array(3001).fill(["a", "b"])]]) assert.ok(readBranchSheet(sheet).error);
});

test("new rows get official places; an unknown village is kept as typed", () => {
  const { planned, writes } = plan([row(2, { province: "ແຂວງ ອັດຕະປື", district: "ເມືອງພູວົງ", village: "ບ້ານ ວົງສຳພັນ", code: "007" }), row(3, { village: "ບ້ານທີ່ບໍ່ມີຈິງ" })]);
  assert.deepEqual(planned.map((item) => [item.status, !!item.message]), [["new", false], ["new", true]]);
  assert.deepEqual(writes[0], { company: "C-1", branch_name: "ສາຂາ 2", branch_code: "007", province: "ອັດຕະປື", district: "ພູວົງ", village: "ວົງສຳພັນ", village_code: "1705001", is_active: true, id: null });
  assert.deepEqual([writes[1].village, writes[1].village_code], ["ບ້ານທີ່ບໍ່ມີຈິງ", null]);
  assert.equal(plan([row(2, { code: "9" })], [], bus).writes[0].branch_code, null);
});

test("bad and repeated rows are refused without stopping the others", () => {
  const result = plan([row(2, { name: "" }), row(3, { district: "ບໍ່ມີ" }), row(4, { code: "A" }), row(5, { code: "a" }), row(6, { name: "ສາຂາ 4" }), row(7, { name: "x".repeat(121) }), row(8)]);
  assert.deepEqual(statuses(result), ["error", "error", "new", "error", "error", "error", "new"]);
  assert.equal(result.writes.length, 2);
});

test("importing again updates by code or place, never erases, and keeps hidden branches hidden", () => {
  assert.deepEqual(statuses(plan([row(2, { name: "ດົງໂດກ" })], [saved("1")])), ["same"]);
  const { planned, writes } = plan([row(2, { name: "ດົງໂດກ ໃໝ່", code: "d1" })], [saved("1")]);
  assert.equal(planned[0].status, "update");
  assert.deepEqual([writes[0].id, writes[0].branch_name, writes[0].village_code, writes[0].is_active], ["1", "ດົງໂດກ ໃໝ່", "0106039", false]);
  assert.deepEqual(statuses(plan([row(2, { name: "ດົງໂດກ", code: "D2" })], [saved("1"), saved("2", { branch_name: "ອື່ນ", branch_code: "D2" })])), ["error"]);
  assert.deepEqual(statuses(plan([row(2, { name: "ດົງໂດກ" }), row(3, { name: "ໃໝ່", code: "D1" })], [saved("1")])), ["same", "error"]);
});

test("branches from the carrier's own directory are never changed", () => {
  const { planned, writes } = plan([row(2, { name: "ປ່ຽນຊື່", code: "D1", village: "ດົງໂດກ" })], [saved("1", { is_custom: false })]);
  assert.deepEqual([planned[0].status, writes], ["exists", []]);
  const shared = [saved("1", { is_custom: false }), saved("2", { is_custom: false, branch_name: "ອື່ນ" })];
  assert.deepEqual(statuses(plan([row(2, { name: "ອື່ນ", code: "D1" }), row(3, { name: "ທີສາມ", code: "D1" })], shared)), ["exists", "error"]);
});
