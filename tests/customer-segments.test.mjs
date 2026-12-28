import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import ts from "typescript";
import * as provinces from "../lib/laos-provinces.ts";

function load(path, modules) {
  const source = readFileSync(new URL(path, import.meta.url), "utf8");
  const { outputText } = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2021 } });
  const compiled = { exports: {} };
  new Function("require", "module", "exports", outputText)((name) => modules[name], compiled, compiled.exports);
  return compiled.exports;
}
const provinceMap = load("../lib/customer-province-map.ts", { "@/lib/laos-provinces": provinces });
const { buildCustomerProfiles, buildPeriodTotals, buildDeliveryTrend, buildMatrix, getCustomerSegment, getWhatsAppLink } =
  load("../lib/customer-segments.ts", { "@/lib/customer-province-map": provinceMap });

const row = (overrides = {}) => ({
  order_id: "o1", status: "delivered", updated_at: "2026-12-01T10:00:00Z", order_date: "2026-12-01", delivery_scheduled_at: "2026-12-05T05:00:00Z",
  work_category: "sports", market_province: "A", market_district: "", is_store_pickup: false,
  shirt_quantity: 10, order_net_total: 100, customer_phone: "02012345678", customer_whatsapp: null, ...overrides,
});
const today = "2026-12-28";

test("segment boundaries sit at 90 and 180 days", () => {
  assert.equal(getCustomerSegment(1, 90), "new");
  assert.equal(getCustomerSegment(2, 90), "repeat");
  assert.equal(getCustomerSegment(3, 0), "loyal");
  assert.equal(getCustomerSegment(9, 91), "at_risk");
  assert.equal(getCustomerSegment(9, 180), "at_risk");
  assert.equal(getCustomerSegment(1, 181), "lapsed");
});

test("orders under one phone combine, repeat deliveries of one order count once", () => {
  const [profile, ...rest] = buildCustomerProfiles([
    row(), row({ updated_at: "2026-12-02T10:00:00Z" }),
    row({ order_id: "o2", customer_phone: "+856 20 1234 5678", order_date: "2026-12-20", work_category: "boat_racing", market_province: "B" }),
    row({ order_id: "o3", status: "approved" }),
    row({ order_id: "o4", customer_phone: null }),
  ], today);
  assert.equal(rest.length, 0);
  assert.equal(profile.orders, 2);
  assert.equal(profile.sales, 200);
  assert.equal(profile.daysSince, 8);
  assert.equal(profile.segment, "repeat");
  assert.equal(profile.province, "B");
  assert.equal(profile.topCategory, "boat_racing");
});

test("new and returning customers are judged on full history, not just the period", () => {
  const old = row({ order_id: "old", order_date: "2026-01-05" });
  const period = [row(), row({ order_id: "o2", customer_phone: "02099999999" }), row({ order_id: "o3", customer_phone: "02099999999" })];
  const totals = buildPeriodTotals(period, buildCustomerProfiles([old, ...period], today));
  assert.equal(totals.customers, 2);
  assert.equal(totals.newCustomers, 1);
  assert.equal(totals.returningCustomers, 1);
  assert.equal(totals.averageOrder, 100);
});

test("trend is daily for short ranges, monthly for long ones, and keeps gaps", () => {
  const daily = buildDeliveryTrend([row()], "order", "2026-12-01", "2026-12-03");
  assert.equal(daily.unit, "day");
  assert.deepEqual(daily.points.map((point) => point.orders), [1, 0, 0]);
  const monthly = buildDeliveryTrend([row()], "order", "2025-11-15", "2026-12-28");
  assert.equal(monthly.unit, "month");
  assert.equal(monthly.points.length, 14);
  assert.equal(monthly.points.at(-1).orders, 1);
  assert.deepEqual(buildDeliveryTrend([], "order", "", "").points, []);
});

test("matrix totals match their cells", () => {
  const matrix = buildMatrix([row(), row({ order_id: "o2", work_category: "other" }), row({ order_id: "o3", market_province: "B" })], (r) => r.market_province, (r) => r.work_category);
  assert.equal(matrix.rows[0].key, "A");
  assert.equal(matrix.rows[0].total.orders, 2);
  assert.equal(matrix.columns[0].key, "sports");
  assert.equal(matrix.columns[0].total.sales, 200);
  assert.equal(matrix.rows[1].values.other, undefined);
});

test("WhatsApp links are only built for complete Lao mobile numbers", () => {
  assert.equal(getWhatsAppLink("2012345678"), "https://wa.me/8562012345678");
  assert.equal(getWhatsAppLink("21212345"), null);
});
