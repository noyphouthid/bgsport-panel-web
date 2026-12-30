import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import ts from "typescript";
function load(path, deps = {}) {
  const { outputText } = ts.transpileModule(readFileSync(new URL(path, import.meta.url), "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } });
  const compiled = { exports: {} };
  new Function("require", "module", "exports", outputText)((name) => { assert.ok(name in deps, name); return deps[name]; }, compiled, compiled.exports);
  return compiled.exports;
}
const provinces = load("../lib/laos-provinces.ts");
const districts = load("../lib/laos-districts.ts", { "@/lib/laos-provinces": provinces });
const branches = load("../lib/transport-branches.ts", { "@/lib/laos-provinces": provinces, "@/lib/laos-districts": districts });
const lib = load("../lib/delivery-locations.ts", { "@/lib/laos-provinces": provinces, "@/lib/laos-districts": districts, "@/lib/transport-branches": branches });
const id = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const bill = (n, district, extra = {}) => ({ id: id(n), requestNo: `R${n}`, orderCode: `O${n}`, scheduledAt: null, branch: "", carriers: [], province: "ນະຄອນຫຼວງວຽງຈັນ", district, branchCode: null, ...extra });

test("a bill correction wins over a text correction, which wins over the automatic match", () => {
  const row = { id: id(1), province: "ນະຄອນຫຼວງວຽງຈັນ", district: "ສີໂຄດ" };
  const code = (entries) => lib.resolveDeliveryLocation(row, new Map(entries)).districtCode;
  const text = [lib.textKey(row.province, row.district), "0106"], own = [lib.billKey(row.id), "0601"];
  assert.equal(code([]), "0102");
  assert.equal(code([text]), "0106");
  assert.equal(code([text, own]), "0601");
  assert.equal(code([[lib.billKey(row.id), "9999"]]), "0102", "an unknown code is ignored");
  assert.deepEqual(lib.resolveDeliveryLocation(row, new Map([own])), { province: "ຫຼວງພະບາງ", district: "ຫຼວງພະບາງ", districtCode: "0601" });
});

test("groups report what still needs checking", () => {
  const rows = [bill(1, "ໄຊທານີ"), bill(2, "ໄຊທານີ "), bill(3, "ໄຊຖານີ"), bill(4, "ສີໂຄດຕະບອງ", { branchCode: "0106" }), bill(5, '"'), bill(6, '"')];
  const status = (codes) => Object.fromEntries(lib.groupLocationBills(rows, new Map(codes)).map((g) => [g.district, `${g.status}:${g.bills.length}`]));
  assert.deepEqual(status([]), { "ໄຊທານີ": "exact:2", "ໄຊຖານີ": "adjusted:1", "ສີໂຄດຕະບອງ": "conflict:1", '"': "unresolved:2" });
  assert.equal(status([[lib.billKey(id(5)), "0101"]])['"'], "unresolved:2", "one corrected bill does not finish the group");
  assert.equal(status([[lib.billKey(id(5)), "0101"], [lib.billKey(id(6)), "0102"]])['"'], "reviewed:2");
  assert.equal(status([[lib.textKey("ນະຄອນຫຼວງວຽງຈັນ", "ໄຊຖານີ"), "0106"]])["ໄຊຖານີ"], "reviewed:1");
});

test("carrier branches suggest a district only when they are unambiguous", () => {
  const row = (branch_code, branch_name, district) => ({ company: "HAL", branch_code, branch_name, province: "ນະຄອນຫຼວງວຽງຈັນ", district });
  const find = lib.buildBranchDistrictLookup([row("H1", "A", "ໄຊທານີ"), row("H2", "Same", "ໄຊທານີ"), row("H3", "Same", "ໄຊເສດຖາ"), row("H4", "Same", "ໄຊທານີ")]);
  assert.equal(find(["HAL Logistic"], "H1", ""), "0106");
  assert.equal(find(["HAL Logistic"], null, " A "), "0106");
  assert.equal(find(["HAL Logistic"], null, "Same"), null);
  assert.equal(find(["Anousith Express"], "H1", "A"), null);
  assert.equal(find(["HAL Logistic", "Anousith Express"], "H1", "A"), null);
});

test("invalid corrections are refused, and text without letters needs a bill correction", () => {
  const text = { kind: "text", province: "A", district: "ແລະ", code: "0106" };
  assert.equal(lib.validateLocationCorrections([text, text]).rows.length, 1, "duplicates collapse for the upsert");
  for (const items of [null, [], [null], [{ ...text, code: "9999" }], [{ ...text, district: '"' }], [{ ...text, district: "" }], [{ kind: "bill", requestId: "x", code: "0106" }], Array(501).fill(text)])
    assert.ok("error" in lib.validateLocationCorrections(items));
  assert.equal(lib.validateLocationCorrections([{ kind: "bill", requestId: id(1), code: "0106" }]).rows[0].match_key, `bill:${id(1)}`);
});

test("the review page is superadmin only until a superadmin grants it", () => {
  const permissions = load("../lib/user-permissions.ts", { "@/lib/app-navigation": load("../lib/app-navigation.ts") });
  const { canAccessPath } = load("../lib/access-control.ts", { "@/lib/user-permissions": permissions });
  const path = "/settings/delivery-locations";
  assert.equal(canAccessPath(path, "superadmin"), true);
  for (const role of ["admin", "manager", "accountant", "staff", "agent"]) {
    assert.equal(canAccessPath(path, role), false, role);
    assert.equal(canAccessPath(path, role, { access: { [path]: "allow" } }), role !== "agent", role);
  }
});

test("reviewing and writing corrections follow access to the settings page", async () => {
  const asked = [];
  const route = load("../app/api/delivery-locations/route.ts", {
    "next/server": { NextResponse: { json: (body, init) => ({ body, status: init?.status ?? 200 }) } },
    "@/lib/admin-api-auth": { getActorFromAuthHeader: () => assert.fail("review and writes check the page") },
    "@/lib/page-access": { getPageActor: async (_header, page) => { asked.push(page); return null; } },
    "@/lib/supabase-admin": { getSupabaseAdmin: () => assert.fail("no database access without an actor") },
    "@/lib/report-query": {}, "@/lib/shipping-carriers": {}, "@/lib/delivery-locations": lib,
  });
  const req = (query = "") => ({ headers: new Headers(), nextUrl: new URL(`http://x/api${query}`) });
  for (const call of [route.GET(req("?view=review")), route.PUT(req()), route.DELETE(req())]) assert.equal((await call).status, 403);
  assert.deepEqual(asked, Array(3).fill("/settings/delivery-locations"));
});

test("bills of a carrier the shop added find their branch district", () => {
  const row = { company: "C-1A2B3C4D", branch_code: "JT-1", branch_name: "ດົງໂດກ", province: "ນະຄອນຫຼວງວຽງຈັນ", district: "ໄຊທານີ" };
  const find = lib.buildBranchDistrictLookup([row], [{ company: row.company, transporter: "J&T Express" }]);
  assert.equal(find(["J&T Express"], "JT-1", null), "0106");
  assert.equal(find(["J&T Express"], null, "ດົງໂດກ"), "0106");
  assert.equal(find(["Unknown"], "JT-1", null), null);
  assert.equal(find(["J&T Express", "HAL Logistic"], "JT-1", null), null);
});
