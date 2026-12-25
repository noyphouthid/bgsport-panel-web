import assert from "node:assert/strict";
import test from "node:test";
import { buildShipmentPayment, describeShipmentPayment, getShipmentPaymentParts, getShipmentRecordMethods } from "../lib/shipment-payment.ts";
import { mergeShipmentsByOrder } from "../lib/shipped-order-report.ts";

test("entered amounts survive saving and reopening", () => {
  for (const [transfer, cash] of [[300000, 200000], [250000, 250000], [500000, 0], [0, 500000], [0.1, 0.2]]) {
    const { amount, method, cashPart } = buildShipmentPayment(transfer, cash);
    const parts = getShipmentPaymentParts({ payment_amount: amount, payment_method: method, payment_cash_amount: cashPart });
    assert.equal(parts.find((part) => part.method === "transfer")?.amount ?? 0, transfer);
    assert.equal(parts.find((part) => part.method === "cash")?.amount ?? 0, cash);
  }
  assert.deepEqual(buildShipmentPayment(0, 0), { amount: 0, method: null, cashPart: null });
});

test("requests saved before split payments keep their single method", () => {
  assert.deepEqual(getShipmentPaymentParts({ payment_amount: 100, payment_method: "cash" }), [{ method: "cash", amount: 100 }]);
  assert.deepEqual(getShipmentPaymentParts({ payment_amount: 100, payment_method: null }), [{ method: "transfer", amount: 100 }]);
  assert.deepEqual(getShipmentPaymentParts({ payment_amount: 0, payment_method: null }), []);
  assert.equal(describeShipmentPayment({ payment_amount: 500000, payment_method: "transfer", payment_cash_amount: 200000 }), "ໂອນເງິນ 300,000 + ເງິນສົດ 200,000");
});

test("a mixed shipment matches both methods in reports", () => {
  const paymentMethods = getShipmentRecordMethods({ collected_amount: 500, payment_method: "transfer", shipment_payments: [{ payment_method: "cash" }, { payment_method: "transfer" }] });
  assert.deepEqual(paymentMethods, ["transfer", "cash"]);
  assert.deepEqual(getShipmentRecordMethods({ collected_amount: 500, payment_method: "cash", shipment_payments: [] }), ["cash"]);
  assert.deepEqual(getShipmentRecordMethods({ collected_amount: 0, payment_method: null }), []);
  const [row] = mergeShipmentsByOrder([{ orderId: "1", orderCode: "A", factoryBillCode: null, shippedAt: "2026-12-25T00:00:00Z", shippedBy: "x", shirts: 1, netTotal: 1, collectedAmount: 500, paymentMethod: "transfer", paymentMethods }]);
  assert.deepEqual(row.paymentMethods, ["transfer", "cash"]);
});
