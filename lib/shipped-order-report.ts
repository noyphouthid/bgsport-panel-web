export type ShipmentPaymentMethod = "cash" | "transfer";

export type ShipmentRecordInput = {
  orderId: string;
  orderCode: string;
  factoryBillCode: string | null;
  shippedAt: string;
  shippedBy: string;
  shirts: number;
  netTotal: number;
  collectedAmount: number;
  paymentMethod: ShipmentPaymentMethod | null;
  /** Every method used, when one shipment was paid by both cash and transfer. */
  paymentMethods?: ShipmentPaymentMethod[];
};

export type ShippedOrderReportRow = Omit<ShipmentRecordInput, "paymentMethod" | "paymentMethods"> & {
  paymentMethods: ShipmentPaymentMethod[];
};

export type ShipperSummary = {
  shipperKey: string;
  shipperName: string;
  ordersTotal: number;
  shirtsTotal: number;
  collectedTotal: number;
  valueTotal: number;
};

export const UNNAMED_SHIPPER_LABEL = "ບໍ່ໄດ້ລະບຸຜູ້ຈັດສົ່ງ";

// `shipped_by` is free text, so spacing or letter case must not split one employee's total.
export function getShipperKey(shippedBy: string | null | undefined) {
  return String(shippedBy || "").trim().toLowerCase().replace(/\s+/g, " ");
}

/**
 * An order with several QR labels gets one shipment record per label. The order is
 * credited once, to its earliest shipper, while money collected on every record is kept.
 */
export function mergeShipmentsByOrder(records: readonly ShipmentRecordInput[]) {
  const byOrder = new Map<string, ShippedOrderReportRow>();
  for (const record of records) {
    const current = byOrder.get(record.orderId);
    const methods = record.collectedAmount > 0 ? record.paymentMethods ?? (record.paymentMethod ? [record.paymentMethod] : []) : [];
    if (!current) {
      byOrder.set(record.orderId, {
        orderId: record.orderId,
        orderCode: record.orderCode,
        factoryBillCode: record.factoryBillCode,
        shippedAt: record.shippedAt,
        shippedBy: record.shippedBy,
        shirts: record.shirts,
        netTotal: record.netTotal,
        collectedAmount: record.collectedAmount,
        paymentMethods: [...methods],
      });
      continue;
    }
    const isEarlier = new Date(record.shippedAt).getTime() < new Date(current.shippedAt).getTime();
    if (isEarlier) {
      current.shippedAt = record.shippedAt;
      current.shippedBy = record.shippedBy;
    }
    current.collectedAmount += record.collectedAmount;
    for (const method of methods) if (!current.paymentMethods.includes(method)) current.paymentMethods.push(method);
  }
  return [...byOrder.values()].sort((a, b) => new Date(b.shippedAt).getTime() - new Date(a.shippedAt).getTime());
}

export function summarizeShipmentsByShipper(rows: readonly ShippedOrderReportRow[]) {
  const grouped = new Map<string, ShipperSummary>();
  for (const row of rows) {
    const shipperKey = getShipperKey(row.shippedBy);
    const current = grouped.get(shipperKey) ?? {
      shipperKey,
      shipperName: row.shippedBy.trim().replace(/\s+/g, " ") || UNNAMED_SHIPPER_LABEL,
      ordersTotal: 0,
      shirtsTotal: 0,
      collectedTotal: 0,
      valueTotal: 0,
    };
    current.ordersTotal += 1;
    current.shirtsTotal += row.shirts;
    current.collectedTotal += row.collectedAmount;
    current.valueTotal += row.netTotal;
    grouped.set(shipperKey, current);
  }
  return [...grouped.values()].sort((a, b) => b.ordersTotal - a.ordersTotal || a.shipperName.localeCompare(b.shipperName));
}

export function getPaymentMethodsLabel(methods: readonly ShipmentPaymentMethod[]) {
  if (methods.length === 0) return "ບໍ່ມີການຮັບເງິນ";
  return methods.map((method) => (method === "cash" ? "ເງິນສົດ" : "ໂອນເງິນ")).join(" + ");
}
