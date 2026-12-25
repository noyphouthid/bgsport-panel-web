export type ShipmentPaymentMethod = "cash" | "transfer";
export type ShipmentPaymentPart = { method: ShipmentPaymentMethod; amount: number };

type RequestPayment = {
  payment_amount: number | null;
  payment_method: ShipmentPaymentMethod | null;
  payment_cash_amount?: number | null;
};

const LABELS: Record<ShipmentPaymentMethod, string> = { transfer: "ໂອນເງິນ", cash: "ເງິນສົດ" };
const toCents = (value: number) => Math.round(value * 100);

/** Splits a request's total into one part per method; amounts always add up to payment_amount. */
export function getShipmentPaymentParts(request: RequestPayment): ShipmentPaymentPart[] {
  const total = Number(request.payment_amount) || 0;
  if (total <= 0) return [];
  const cash = Number(request.payment_cash_amount) || 0;
  if (cash > 0 && cash < total) {
    return [
      { method: "transfer", amount: (toCents(total) - toCents(cash)) / 100 },
      { method: "cash", amount: cash },
    ];
  }
  return [{ method: request.payment_method === "cash" ? "cash" : "transfer", amount: total }];
}

/** Request columns for the entered amounts. cashPart is set only when both methods were used. */
export function buildShipmentPayment(transfer: number, cash: number) {
  const amount = (toCents(transfer) + toCents(cash)) / 100;
  const method: ShipmentPaymentMethod | null = transfer > 0 ? "transfer" : cash > 0 ? "cash" : null;
  return { amount, method, cashPart: transfer > 0 && cash > 0 ? cash : null };
}

/** e.g. "ໂອນເງິນ 300,000 + ເງິນສົດ 200,000"; empty when nothing was paid. */
export function describeShipmentPayment(request: RequestPayment) {
  return getShipmentPaymentParts(request).map((part) => `${LABELS[part.method]} ${part.amount.toLocaleString("en-US")}`).join(" + ");
}

/** Methods used by a shipment record, from its payment rows, or the record itself when it has none. */
export function getShipmentRecordMethods(record: {
  collected_amount: number | null;
  payment_method: ShipmentPaymentMethod | null;
  shipment_payments?: Array<{ payment_method: ShipmentPaymentMethod }> | null;
}): ShipmentPaymentMethod[] {
  const used = new Set((record.shipment_payments ?? []).map((row) => row.payment_method));
  if (used.size === 0 && record.payment_method && Number(record.collected_amount) > 0) used.add(record.payment_method);
  return (["transfer", "cash"] as const).filter((method) => used.has(method));
}
