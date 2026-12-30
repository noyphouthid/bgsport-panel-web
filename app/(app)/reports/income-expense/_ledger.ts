import type { ProfitRecognitionFields } from "@/lib/profit-recognition";

export type OrderLite = ProfitRecognitionFields & {
  id: string;
  order_code: string;
  customer_phone: string | null;
  factory_bill_code: string | null;
  net_total: number;
  factory_cost: number;
  shipment_completed_at: string | null;
  shipment_status?: "pending" | "shipped" | null;
};

export type PaymentTransactionRow = {
  id: string;
  order_id: string;
  amount: number;
  paid_at: string;
  note: string | null;
  created_at?: string | null;
};

export type ManualEntryRow = {
  id: string;
  entry_type: "income" | "expense";
  entry_date: string;
  category: string;
  title: string;
  amount: number;
  payment_method: "cash" | "transfer" | "other" | null;
  reference_code: string | null;
  note: string | null;
  created_by_name: string | null;
  created_at: string;
  updated_at?: string | null;
};

export type LedgerSource = "customer_payment" | "manual" | "payroll";
export type EntryTypeFilter = "all" | "income" | "expense";
export type SourceFilter = "all" | LedgerSource;
export type LedgerRow = {
  id: string;
  entryType: "income" | "expense";
  source: LedgerSource;
  occurredAt: string;
  category: string;
  title: string;
  amount: number;
  paymentMethod: "cash" | "transfer" | "other" | "unknown";
  referenceCode: string | null;
  note: string | null;
  orderCode: string | null;
  customerPhone: string | null;
  factoryBillCode: string | null;
  createdByName: string | null;
  isManual: boolean;
};

export type FormState = {
  entryType: "income" | "expense";
  entryDate: string;
  category: string;
  title: string;
  amount: string;
  paymentMethod: "cash" | "transfer" | "other";
  referenceCode: string;
  note: string;
};

export const INCOME_CATEGORY_PRESETS = ["ລາຍຮັບອື່ນໆ", "ຮັບເງິນເພີ່ມ", "ປັບເຂົ້າບັນຊີ", "ຮັບຄືນຄ່າໃຊ້ຈ່າຍ"];
export const EXPENSE_CATEGORY_PRESETS = ["ຄ່ານ້ຳ-ຄ່າໄຟ", "ຄ່າພະນັກງານ", "ຄ່າເຊົ່າ", "ອື່ນໆ"];

export function toDateInputValue(date: Date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export function toDateTimeInputValue(date: Date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  const hours = String(date.getHours()).padStart(2, "0");
  const minutes = String(date.getMinutes()).padStart(2, "0");
  return `${year}-${month}-${day}T${hours}:${minutes}`;
}

export type DatePreset = "today" | "7days" | "month" | "lastMonth";

export function getPresetRange(preset: DatePreset, now = new Date()) {
  const [year, month, day] = [now.getFullYear(), now.getMonth(), now.getDate()];
  const range = (from: Date, to: Date) => ({ from: toDateInputValue(from), to: toDateInputValue(to) });
  if (preset === "today") return range(now, now);
  if (preset === "7days") return range(new Date(year, month, day - 6), now);
  if (preset === "lastMonth") return range(new Date(year, month - 1, 1), new Date(year, month, 0));
  return range(new Date(year, month, 1), new Date(year, month + 1, 0));
}

export function createDefaultFormState(): FormState {
  return {
    entryType: "expense",
    entryDate: toDateTimeInputValue(new Date()),
    category: "",
    title: "",
    amount: "",
    paymentMethod: "cash",
    referenceCode: "",
    note: "",
  };
}

export function formatDateTime(value: string | null | undefined) {
  if (!value) return "-";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "-";
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  const hh = String(date.getHours()).padStart(2, "0");
  const mm = String(date.getMinutes()).padStart(2, "0");
  return `${d}/${m}/${y} ${hh}:${mm}`;
}

export function getDayKey(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

/** Money in and out per day, or per month once days would be too thin to read. */
export function buildTrend(rows: readonly LedgerRow[], from: string, to: string) {
  if (!from || !to || from > to) return { unit: "day" as const, points: [] };
  const cursor = new Date(`${from}T00:00:00`);
  const end = new Date(`${to}T00:00:00`);
  const unit = end.getTime() - cursor.getTime() > 62 * 86_400_000 ? ("month" as const) : ("day" as const);
  const keyLength = unit === "day" ? 10 : 7;
  const points = new Map<string, { key: string; income: number; expense: number }>();
  for (; cursor <= end; cursor.setDate(cursor.getDate() + 1)) {
    const key = toDateInputValue(cursor).slice(0, keyLength);
    if (!points.has(key)) points.set(key, { key, income: 0, expense: 0 });
  }
  for (const row of rows) {
    const point = points.get(getDayKey(row.occurredAt).slice(0, keyLength));
    if (!point) continue;
    // Expenses go below the zero line.
    if (row.entryType === "income") point.income += row.amount;
    else point.expense -= row.amount;
  }
  return { unit, points: [...points.values()] };
}

export function getEntryTypeLabel(value: LedgerRow["entryType"]) {
  return value === "income" ? "ລາຍຮັບ" : "ລາຍຈ່າຍ";
}

export function getSourceLabel(value: LedgerSource) {
  if (value === "customer_payment") return "ຮັບເງິນລູກຄ້າ";
  if (value === "payroll") return "ເງິນເດືອນພະນັກງານ";
  return "ບັນທຶກເພີ່ມເອງ";
}

export function getPaymentMethodLabel(value: LedgerRow["paymentMethod"] | FormState["paymentMethod"] | null) {
  if (value === "cash") return "ເງິນສົດ";
  if (value === "transfer") return "ໂອນ";
  if (value === "other") return "ອື່ນໆ";
  return "ບໍ່ລະບຸ";
}

export function normalizeLedgerPaymentMethod(value: string | null | undefined): LedgerRow["paymentMethod"] {
  if (value === "cash" || value === "transfer" || value === "other") return value;
  return "unknown";
}

export function getExpenseGroup(category: string) {
  const value = category.trim().toLowerCase();
  if (
    value.includes("ນ້ຳ") ||
    value.includes("ໄຟ") ||
    value.includes("water") ||
    value.includes("electric")
  ) {
    return "utilities";
  }
  if (
    value.includes("ພະນັກງານ") ||
    value.includes("ເງິນເດືອນ") ||
    value.includes("salary") ||
    value.includes("staff")
  ) {
    return "staff";
  }
  if (value.includes("ເຊົ່າ") || value.includes("rent")) {
    return "rent";
  }
  return "other";
}

const EXPENSE_GROUP_LABELS = { utilities: "ຄ່ານ້ຳ-ຄ່າໄຟ", staff: "ຄ່າພະນັກງານ", rent: "ຄ່າເຊົ່າ", other: "ອື່ນໆ" };

/** The shop's four main expense groups, each with the categories recorded inside it. */
export function buildExpenseGroups(rows: readonly LedgerRow[]) {
  const categories = new Map<string, number>();
  for (const row of rows) {
    if (row.entryType === "expense") categories.set(row.category, (categories.get(row.category) || 0) + row.amount);
  }
  const entries = [...categories].map(([name, amount]) => ({ name, amount })).sort((a, b) => b.amount - a.amount);
  return (Object.keys(EXPENSE_GROUP_LABELS) as Array<keyof typeof EXPENSE_GROUP_LABELS>)
    .map((key) => {
      const items = entries.filter((entry) => getExpenseGroup(entry.name) === key);
      return { key, label: EXPENSE_GROUP_LABELS[key], items, amount: items.reduce((sum, item) => sum + item.amount, 0) };
    })
    .sort((a, b) => b.amount - a.amount);
}

export function sumAmount(rows: readonly LedgerRow[], match: (row: LedgerRow) => boolean) {
  return rows.reduce((sum, row) => (match(row) ? sum + row.amount : sum), 0);
}

export function matchesSearch(row: LedgerRow, query: string) {
  const normalized = query.trim().toLowerCase();
  if (!normalized) return true;

  const haystacks = [
    row.title,
    row.category,
    row.referenceCode || "",
    row.note || "",
    row.orderCode || "",
    row.factoryBillCode || "",
    row.customerPhone || "",
    row.createdByName || "",
  ].map((item) => item.toLowerCase());

  return haystacks.some((item) => item.includes(normalized));
}
