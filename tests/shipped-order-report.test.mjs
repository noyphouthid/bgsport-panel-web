import assert from "node:assert/strict";
import test from "node:test";
import {
  getPaymentMethodsLabel,
  getShipperKey,
  mergeShipmentsByOrder,
  summarizeShipmentsByShipper,
  UNNAMED_SHIPPER_LABEL,
} from "../lib/shipped-order-report.ts";

const record = (orderId, shippedBy, shippedAt = "2026-11-02T03:00:00Z", collectedAmount = 0, paymentMethod = null) => ({
  orderId,
  orderCode: `BG-${orderId}`,
  factoryBillCode: null,
  shippedAt,
  shippedBy,
  shirts: 10,
  netTotal: 1000,
  collectedAmount,
  paymentMethod,
});

test("spacing and letter case do not split one shipper's total", () => {
  assert.equal(getShipperKey("  Noy   Phouthid "), "noy phouthid");
  const summaries = summarizeShipmentsByShipper(mergeShipmentsByOrder([record("1", "Noy Phouthid", undefined, 300, "cash"), record("2", " noy  phouthid ")]));
  assert.equal(summaries.length, 1);
  assert.deepEqual(
    { ...summaries[0], shipperName: undefined },
    { shipperKey: "noy phouthid", shipperName: undefined, ordersTotal: 2, shirtsTotal: 20, collectedTotal: 300, valueTotal: 2000 }
  );
});

test("shippers are ranked by shipped order count", () => {
  const summaries = summarizeShipmentsByShipper(mergeShipmentsByOrder([record("1", "A"), record("2", "B"), record("3", "B")]));
  assert.deepEqual(summaries.map((item) => [item.shipperName, item.ordersTotal]), [["B", 2], ["A", 1]]);
});

test("a blank shipper stays visible instead of disappearing from totals", () => {
  assert.equal(summarizeShipmentsByShipper(mergeShipmentsByOrder([record("1", "   ")]))[0].shipperName, UNNAMED_SHIPPER_LABEL);
});

test("an order shipped on several labels counts once, to its earliest shipper, keeping all money collected", () => {
  const rows = mergeShipmentsByOrder([
    record("1", "Later", "2026-11-03T03:00:00Z", 200, "transfer"),
    record("1", "First", "2026-11-01T03:00:00Z", 500, "cash"),
    record("2", "Other", "2026-11-02T03:00:00Z"),
  ]);
  assert.deepEqual(
    rows.map((item) => [item.orderId, item.shippedBy, item.shippedAt, item.collectedAmount, item.paymentMethods]),
    [
      ["2", "Other", "2026-11-02T03:00:00Z", 0, []],
      ["1", "First", "2026-11-01T03:00:00Z", 700, ["transfer", "cash"]],
    ]
  );
});

test("payment labels", () => {
  assert.equal(getPaymentMethodsLabel([]), "ບໍ່ມີການຮັບເງິນ");
  assert.equal(getPaymentMethodsLabel(["cash", "transfer"]), "ເງິນສົດ + ໂອນເງິນ");
});
