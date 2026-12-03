import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import ts from "typescript";

function loadTs(path, dependencies = {}) {
  const { outputText } = ts.transpileModule(readFileSync(new URL(path, import.meta.url), "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  });
  const compiled = { exports: {} };
  new Function("require", "module", "exports", outputText)(name => {
    assert.ok(name in dependencies, `Unexpected dependency: ${name}`);
    return dependencies[name];
  }, compiled, compiled.exports);
  return compiled.exports;
}

const categories = loadTs("../lib/order-work-category.ts");
const media = loadTs("../lib/order-media.ts");
const assets = loadTs("../lib/factory-deposit-assets.ts", {
  "@/lib/order-media": media, "@/lib/order-work-category": categories,
});
const permissions = loadTs("../lib/user-permissions.ts", { "@/lib/app-navigation": loadTs("../lib/app-navigation.ts") });
const access = loadTs("../lib/access-control.ts", { "@/lib/user-permissions": permissions });
const item = (name = "design.png") => ({ mockup_url: `https://assets.example/${name}`, mockup_file_name: name });
const order = (id, overrides = {}) => ({
  id, deposit_no: `DP-${id}`, deposit_date: "2026-12-01", order_code: "RK26-9124+2",
  status: "approved", customer_name: "Customer", customer_phone: "2099999999", team_name: "Team A",
  production_priority: "normal", work_category: "sports", work_category_label: "Sports",
  production_items: [item()], pants_items: [], created_by_user_id: "admin", agent_user_id: null,
  ...overrides,
});

test("extracts every shirt and pants mockup without including deposit slips", () => {
  const rows = assets.extractDepositAssets([order("1", {
    production_items: [item(), item("back.webp")], pants_items: [item("pants.jpg")],
    transfer_slip_url: "https://assets.example/slip.png",
  })]);
  assert.deepEqual(rows.map(row => [row.product, row.itemIndex, row.fileName]), [["shirt", 0, "design.png"], ["shirt", 1, "back.webp"], ["pants", 0, "pants.jpg"]]);
  assert.equal(new Set(rows.map(row => row.id)).size, 3);
});

test("ignores malformed items, preserves slot numbers and resolves path-only legacy images", () => {
  const [row] = assets.extractDepositAssets([order("1", {
    production_items: [null, "bad", [], {}, { mockup_url: 1 }, { mockup_path: "folder/legacy.png" }], pants_items: {},
  })], path => `https://storage.example/${path}`);
  assert.equal(row.itemIndex, 5);
  assert.equal(row.url, "https://storage.example/folder/legacy.png");
  assert.equal(row.fileName, "legacy.png");
  assert.deepEqual(assets.extractDepositAssets([order("2", { production_items: null, pants_items: "bad" })]), []);
});

test("missing categories remain selectable and separate from other", () => {
  const rows = assets.extractDepositAssets([order("1", { work_category: null }), order("2", { work_category: "other" })]);
  const filtered = assets.filterDepositAssets(rows, { ...assets.EMPTY_DEPOSIT_ASSET_FILTERS, category: assets.UNSPECIFIED_WORK_CATEGORY });
  assert.deepEqual(filtered.map(row => row.order.id), ["1"]);
});

test("configured and inactive categories plus historical custom labels can be filtered", () => {
  const orders = [order("1", { work_category: "legacy_event", work_category_label: "Legacy Event" })];
  const options = assets.getDepositAssetCategoryOptions(orders, [{ code: "sports", label: "Updated Sports" }, { code: "retired", label: "Retired" }]);
  assert.equal(options.find(row => row.value === "sports").label, "Updated Sports");
  assert.equal(options.find(row => row.value === "legacy_event").label, "Legacy Event");
  assert.ok(options.some(row => row.value === "retired"));
  assert.equal(assets.filterDepositAssets(assets.extractDepositAssets(orders), { ...assets.EMPTY_DEPOSIT_ASSET_FILTERS, query: "legacy event" }, options).length, 1);
});

test("category, product, priority and status filters combine", () => {
  const rows = assets.extractDepositAssets([
    order("1", { production_priority: "urgent", pants_items: [item("pants.png")] }),
    order("2", { work_category: "automotive", production_priority: "urgent" }),
    order("3", { status: "draft" }),
  ]);
  const filtered = assets.filterDepositAssets(rows, { ...assets.EMPTY_DEPOSIT_ASSET_FILTERS, category: "sports", product: "pants", priority: "urgent", status: "approved" });
  assert.deepEqual(filtered.map(row => row.id), ["1:pants:0"]);
});

test("date filters include both boundary days and use deposit dates", () => {
  const rows = assets.extractDepositAssets([
    order("1", { deposit_date: "2025-12-01" }), order("2"),
    order("3", { deposit_date: "2026-12-31" }), order("4", { deposit_date: "2027-01-01" }),
  ]);
  const filtered = assets.filterDepositAssets(rows, { ...assets.EMPTY_DEPOSIT_ASSET_FILTERS, year: 2026, month: 12, dateFrom: "2026-12-01", dateTo: "2026-12-31" });
  assert.deepEqual(filtered.map(row => row.order.id), ["2", "3"]);
  assert.equal(assets.filterDepositAssets(rows, assets.EMPTY_DEPOSIT_ASSET_FILTERS).length, 4);
});

test("search matches codes including suffixes, names, phones, teams and filenames", () => {
  const rows = assets.extractDepositAssets([order("1")]);
  for (const query of ["  rk26-9124+2  ", "DP-1", "CUSTOMER", "209999", "team a", "design.png"]) {
    assert.equal(assets.filterDepositAssets(rows, { ...assets.EMPTY_DEPOSIT_ASSET_FILTERS, query }).length, 1, query);
  }
  assert.equal(assets.filterDepositAssets(rows, { ...assets.EMPTY_DEPOSIT_ASSET_FILTERS, query: "missing" }).length, 0);
});

test("export names preserve image types and never collide across deposits or item kinds", () => {
  const rows = assets.extractDepositAssets([order("1", { pants_items: [item()] }), order("2")]);
  const names = rows.map(assets.buildDepositAssetExportName);
  assert.equal(new Set(names).size, 3);
  assert.ok(names.every(name => name.endsWith(".png") && name.includes("RK26-9124+2")));
  const [unsafe] = assets.extractDepositAssets([order("unsafe/id", { deposit_no: "../../evil", order_code: "../BG:01", production_items: [item("../../../evil.png")] })]);
  assert.doesNotMatch(assets.buildDepositAssetExportName(unsafe), /[/:\\]|\.\./);
  const [webp] = assets.extractDepositAssets([order("3", { production_items: [{ mockup_url: "https://assets.example/design.webp?token=1", mockup_file_name: "no-extension" }] })]);
  assert.ok(assets.buildDepositAssetExportName(webp).endsWith(".webp"));
});

test("deposit viewers can open the gallery with existing explicit access controls", () => {
  const path = "/factory-deposit-orders/assets";
  for (const role of ["superadmin", "admin", "manager", "staff", "accountant", "agent"]) assert.equal(access.canAccessPath(path, role), true, role);
  for (const role of ["graphic", "production"]) assert.equal(access.canAccessPath(path, role), false, role);
  for (const role of ["admin", "staff", "agent"]) assert.equal(access.canAccessPath(path, role, { access: { [path]: "deny" } }), false, role);
  assert.equal(access.canAccessPath(`${path}/unknown`, "staff"), false);
  assert.equal(access.canAccessPath(`${path}/unknown`, "agent", { access: { [path]: "allow" } }), false);
  assert.equal(permissions.ACCESS_PERMISSION_ITEMS.filter(item => item.key === path).length, 1);
});
