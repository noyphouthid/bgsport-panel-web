import { normalizeCustomerPhone, type CustomerMapRow } from "@/lib/customer-province-map";

/** Days since the last order: up to 90 is active, up to 180 needs a follow-up, beyond that is lapsed. */
export const ACTIVE_DAYS = 90;
export const LAPSED_DAYS = 180;
export const LOYAL_ORDERS = 3;

export const CUSTOMER_SEGMENTS = ["loyal", "repeat", "new", "at_risk", "lapsed"] as const;
export type CustomerSegment = (typeof CUSTOMER_SEGMENTS)[number];

export type SegmentRow = CustomerMapRow & {
  delivery_scheduled_at: string;
  transport_receiver_name?: string | null;
};

export type CustomerProfile = {
  contact: string;
  receiverName: string;
  province: string;
  topCategory: string | null;
  orders: number;
  shirts: number;
  sales: number;
  firstOrderId: string;
  firstDate: string;
  lastDate: string;
  daysSince: number;
  segment: CustomerSegment;
};

const DATE = /^\d{4}-(0[1-9]|1[0-2])-\d{2}$/;
const amount = (value: unknown) => Math.max(0, Number(value) || 0);

export function toLocalDate(value: string | Date) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

export function addDays(date: string, days: number) {
  const next = new Date(`${date}T00:00:00Z`);
  next.setUTCDate(next.getUTCDate() + days);
  return next.toISOString().slice(0, 10);
}

export function daysBetween(from: string, to: string) {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
}

export function getCustomerContact(row: Pick<CustomerMapRow, "customer_phone" | "customer_whatsapp">) {
  return normalizeCustomerPhone(row.customer_phone) || normalizeCustomerPhone(row.customer_whatsapp);
}

/** One row per delivered order, using its latest completed delivery. */
export function getDeliveredOrders<T extends CustomerMapRow>(rows: readonly T[]) {
  const orders = new Map<string, T>();
  for (const row of rows) {
    if (row.status !== "delivered") continue;
    const existing = orders.get(row.order_id);
    if (!existing || row.updated_at > existing.updated_at) orders.set(row.order_id, row);
  }
  return [...orders.values()];
}

export function getCustomerSegment(orders: number, daysSince: number): CustomerSegment {
  if (daysSince > LAPSED_DAYS) return "lapsed";
  if (daysSince > ACTIVE_DAYS) return "at_risk";
  if (orders >= LOYAL_ORDERS) return "loyal";
  return orders > 1 ? "repeat" : "new";
}

/** Pass the full history: a customer's segment must not depend on the report's date range. */
export function buildCustomerProfiles(rows: readonly SegmentRow[], today: string): CustomerProfile[] {
  const byContact = new Map<string, Array<SegmentRow & { date: string }>>();
  for (const row of getDeliveredOrders(rows)) {
    const contact = getCustomerContact(row);
    if (!contact) continue;
    const date = DATE.test(row.order_date || "") ? row.order_date! : toLocalDate(row.delivery_scheduled_at);
    if (!date) continue;
    const list = byContact.get(contact) ?? [];
    list.push({ ...row, date });
    byContact.set(contact, list);
  }

  return [...byContact].map(([contact, orders]) => {
    orders.sort((a, b) => a.date.localeCompare(b.date) || a.order_id.localeCompare(b.order_id));
    const last = orders[orders.length - 1];
    const categories = new Map<string, number>();
    // Newest first, so a tie goes to what the customer bought most recently.
    for (const order of [...orders].reverse()) {
      if (order.work_category) categories.set(order.work_category, (categories.get(order.work_category) || 0) + 1);
    }
    const daysSince = Math.max(0, daysBetween(last.date, today));
    return {
      contact,
      receiverName: [...orders].reverse().find((order) => order.transport_receiver_name?.trim())?.transport_receiver_name?.trim() || "",
      province: last.market_province,
      topCategory: [...categories].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null,
      orders: orders.length,
      shirts: orders.reduce((sum, order) => sum + amount(order.shirt_quantity), 0),
      sales: orders.reduce((sum, order) => sum + amount(order.order_net_total), 0),
      firstOrderId: orders[0].order_id,
      firstDate: orders[0].date,
      lastDate: last.date,
      daysSince,
      segment: getCustomerSegment(orders.length, daysSince),
    };
  }).sort((a, b) => b.sales - a.sales || a.contact.localeCompare(b.contact));
}

export function buildPeriodTotals(rows: readonly SegmentRow[], profiles: readonly CustomerProfile[]) {
  const orders = getDeliveredOrders(rows);
  const orderIds = new Set(orders.map((order) => order.order_id));
  const contacts = new Set(orders.map(getCustomerContact).filter((contact): contact is string => Boolean(contact)));
  // New means the first order we have on record is one of the orders in this period.
  const newCustomers = profiles.filter((profile) => contacts.has(profile.contact) && orderIds.has(profile.firstOrderId)).length;
  const sales = orders.reduce((sum, order) => sum + amount(order.order_net_total), 0);
  return {
    orders: orders.length,
    shirts: orders.reduce((sum, order) => sum + amount(order.shirt_quantity), 0),
    sales,
    averageOrder: orders.length ? sales / orders.length : 0,
    customers: contacts.size,
    newCustomers,
    returningCustomers: contacts.size - newCustomers,
    returningShare: contacts.size ? (contacts.size - newCustomers) / contacts.size : 0,
    contacts,
  };
}

export type TrendPoint = { key: string; orders: number; sales: number; customers: number };

/** Daily up to 62 days, monthly beyond that; empty days and months stay in as zero. */
export function buildDeliveryTrend(rows: readonly SegmentRow[], basis: "delivery" | "order", from: string, to: string) {
  const dated = getDeliveredOrders(rows)
    .map((row) => ({ row, date: basis === "order" ? row.order_date || "" : toLocalDate(row.delivery_scheduled_at) }))
    .filter(({ date }) => DATE.test(date));
  const dates = dated.map(({ date }) => date).sort();
  const start = from || dates[0];
  const end = to || dates[dates.length - 1];
  if (!start || !end || start > end) return { unit: "day" as const, points: [] as TrendPoint[] };

  const unit = daysBetween(start, end) < 62 ? ("day" as const) : ("month" as const);
  const buckets = new Map<string, TrendPoint & { contacts: Set<string> }>();
  const addBucket = (key: string) => buckets.set(key, { key, orders: 0, sales: 0, customers: 0, contacts: new Set() });
  if (unit === "day") {
    for (let date = start; date <= end; date = addDays(date, 1)) addBucket(date);
  } else {
    let [year, month] = start.split("-").map(Number);
    for (let key = start.slice(0, 7); key <= end.slice(0, 7); key = `${year}-${String(month).padStart(2, "0")}`) {
      addBucket(key);
      month += 1;
      if (month > 12) { month = 1; year += 1; }
    }
  }
  for (const { row, date } of dated) {
    const bucket = buckets.get(unit === "day" ? date : date.slice(0, 7));
    if (!bucket) continue;
    bucket.orders += 1;
    bucket.sales += amount(row.order_net_total);
    const contact = getCustomerContact(row);
    if (contact) bucket.contacts.add(contact);
  }
  return { unit, points: [...buckets.values()].map(({ contacts, ...point }) => ({ ...point, customers: contacts.size })) };
}

export type MatrixMetric = "orders" | "shirts" | "sales";
export type Matrix = {
  rows: Array<{ key: string; values: Record<string, Record<MatrixMetric, number>>; total: Record<MatrixMetric, number> }>;
  columns: Array<{ key: string; total: Record<MatrixMetric, number> }>;
};

/** Cross-tabulates delivered orders, both sides ordered by number of orders. */
export function buildMatrix(rows: readonly SegmentRow[], getRow: (row: SegmentRow) => string, getColumn: (row: SegmentRow) => string): Matrix {
  const empty = () => ({ orders: 0, shirts: 0, sales: 0 });
  const rowMap = new Map<string, Matrix["rows"][number]>();
  const columnMap = new Map<string, Matrix["columns"][number]>();
  for (const order of getDeliveredOrders(rows)) {
    const rowKey = getRow(order);
    const columnKey = getColumn(order);
    const row = rowMap.get(rowKey) ?? { key: rowKey, values: {}, total: empty() };
    const column = columnMap.get(columnKey) ?? { key: columnKey, total: empty() };
    const cell = (row.values[columnKey] ??= empty());
    for (const target of [cell, row.total, column.total]) {
      target.orders += 1;
      target.shirts += amount(order.shirt_quantity);
      target.sales += amount(order.order_net_total);
    }
    rowMap.set(rowKey, row);
    columnMap.set(columnKey, column);
  }
  const order = (a: { key: string; total: Record<MatrixMetric, number> }, b: { key: string; total: Record<MatrixMetric, number> }) =>
    b.total.orders - a.total.orders || a.key.localeCompare(b.key);
  return { rows: [...rowMap.values()].sort(order), columns: [...columnMap.values()].sort(order) };
}

/** Lao mobile numbers only; anything else cannot be turned into a reliable WhatsApp link. */
export function getWhatsAppLink(contact: string) {
  return /^20\d{8}$/.test(contact) ? `https://wa.me/856${contact}` : null;
}
