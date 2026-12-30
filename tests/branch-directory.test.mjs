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
compile("laos-districts"); compile("transport-branches");
const { branchCopyText, branchSearchKey, matchesBranchSearch } = compile("branch-directory");
const row = { carrier: "Anousith Express", branch: { id: "1", name: "ສາຂາ ວົງສຳພັນ(ເມືອງພູວົງ)", code: "FCS-DP-0088", village: "ວົງສຳພັນ", district: "ພູວົງ", province: "ອັດຕະປື" } };

test("the copied text has the agreed format", () => {
  assert.equal(branchCopyText(row), "ຂົນສົ່ງ Anousith\nຝາກສາຂາ: ສາຂາ ວົງສຳພັນ(ເມືອງພູວົງ)\nລະຫັດສາຂາ: FCS-DP-0088\nເມືອງ: ພູວົງ\nແຂວງ: ອັດຕະປື");
});

test("missing details are left out and stray spacing is removed", () => {
  assert.equal(branchCopyText({ carrier: "ລົດໂດຍສານ", branch: { ...row.branch, name: " ສະຖານີ \n ໃຕ້ ", code: "" } }), "ຂົນສົ່ງ ລົດໂດຍສານ\nຝາກສາຂາ: ສະຖານີ ໃຕ້\nເມືອງ: ພູວົງ\nແຂວງ: ອັດຕະປື");
});

test("search matches every word across place, code and carrier", () => {
  const key = branchSearchKey(row);
  for (const query of ["", "  ", "ພູວົງ anousith", "fcs-dp-0088", "0088", "ວົງສໍາພັນ", "(ເມືອງພູວົງ)"]) assert.ok(matchesBranchSearch(key, query), query);
  for (const query of ["ພູວົງ HAL", "0089"]) assert.ok(!matchesBranchSearch(key, query), query);
});
