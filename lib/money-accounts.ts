// Money accounts: where the money is (cash or bank), how it came in (phase 1-2)
// and how it went out (phase 3).
// Shared by /api/money, the ຍອດເງິນ page and the account settings page.

export const MONEY_ACCOUNTS_MIGRATION = "supabase/migrations/20261221_money_accounts.sql";
export const MONEY_INFLOW_TAGS_MIGRATION = "supabase/migrations/20261222_money_inflow_tags.sql";
export const MONEY_OUTFLOWS_MIGRATION = "supabase/migrations/20261223_money_outflows.sql";
export const MONEY_CASH_COUNTS_MIGRATION = "supabase/migrations/20261224_money_cash_counts.sql";

export type MoneyAccountKind = "cash" | "bank";
export type MoneyMethod = "cash" | "transfer" | "unknown";
export type MoneyInflowSource = "order_payment" | "shipment" | "cod" | "deposit" | "design_deposit" | "other_income";
export type MoneyOutflowSource = "factory_payment" | "payroll" | "commission" | "profit_split" | "expense";
export type MoneySource = MoneyInflowSource | MoneyOutflowSource;
export type MoneyDirection = "in" | "out";
export type MoneyEntryType = "opening" | "transfer";

export type MoneyAccount = {
  id: string;
  kind: MoneyAccountKind;
  name: string;
  bank_name: string | null;
  account_number: string | null;
  account_holder: string | null;
  note: string | null;
  sort_order: number;
  is_active: boolean;
};

export type MoneyAccountInput = Omit<MoneyAccount, "id">;

export type MoneyInflowRow = {
  id: string;
  source: MoneySource;
  method: MoneyMethod;
  amount: number;
  occurred_at: string;
  order_id: string | null;
  note: string | null;
  /** The account it went into, once someone has said so (phase 2). */
  account_id: string | null;
  order_code?: string | null;
};

/** A count of an account's money: what the system expected and what was there. */
export type MoneyCashCount = {
  id: string;
  account_id: string;
  counted_at: string;
  expected_lak: number;
  counted_lak: number;
  difference_lak: number;
  denominations: Record<string, number> | null;
  note: string | null;
  created_by_name: string | null;
  cancelled_at: string | null;
  cancel_reason: string | null;
};

/** Lao kip banknotes, largest first. */
export const LAK_DENOMINATIONS = [100000, 50000, 20000, 10000, 5000, 2000, 1000, 500] as const;

/**
 * Cleans a banknote count: only known notes, whole non-negative numbers.
 * Returns the cleaned counts (empty ones dropped) and their total, or null.
 */
export function readDenominations(value: unknown): { counts: Record<string, number>; total: number } | null {
  if (value === null || value === undefined) return { counts: {}, total: 0 };
  if (typeof value !== "object" || Array.isArray(value)) return null;
  const counts: Record<string, number> = {};
  let total = 0;
  for (const [key, raw] of Object.entries(value as Record<string, unknown>)) {
    const note = Number(key);
    const pieces = Number(raw);
    if (!(LAK_DENOMINATIONS as readonly number[]).includes(note) || !Number.isInteger(pieces) || pieces < 0 || pieces > 1_000_000) return null;
    if (pieces > 0) { counts[String(note)] = pieces; total += note * pieces; }
  }
  return { counts, total };
}

/** A row of money_inflow_v or money_outflow_v. */
export type MoneyFlowRow = MoneyInflowRow;

/**
 * One account's balance: its base (the opening balance or the latest count,
 * whichever is later) + money in - money out + transfers since that base.
 */
export type MoneyAccountBalance = {
  account_id: string;
  base_kind: "opening" | "count" | null;
  base: number;
  /** When the base applies from; null = no opening balance or count yet. */
  base_at: string | null;
  inflow: number;
  outflow: number;
  transfer_in: number;
  transfer_out: number;
  balance: number;
};

/** Accounts offered when recording a payment: no account numbers. */
export type ReceivingAccount = Pick<MoneyAccount, "id" | "kind" | "name" | "bank_name">;

export type MoneyAccountEntry = {
  id: string;
  entry_type: MoneyEntryType;
  from_account_id: string | null;
  to_account_id: string;
  amount_lak: number;
  occurred_at: string;
  note: string | null;
  created_by_name: string | null;
  created_at: string;
  cancelled_at: string | null;
  cancel_reason: string | null;
};

export type MoneySummary = {
  total: number;
  count: number;
  byMethod: Record<MoneyMethod, number>;
  bySource: Record<MoneySource, Record<MoneyMethod, number>>;
  /** Totals per account id; "" holds what no account was given for. */
  byAccount: Record<string, number>;
};

export const MONEY_METHODS: MoneyMethod[] = ["cash", "transfer", "unknown"];
export const MONEY_SOURCES: MoneyInflowSource[] = ["order_payment", "shipment", "cod", "deposit", "design_deposit", "other_income"];
export const OUTFLOW_SOURCES: MoneyOutflowSource[] = ["factory_payment", "payroll", "commission", "profit_split", "expense"];
const ALL_SOURCES: MoneySource[] = [...MONEY_SOURCES, ...OUTFLOW_SOURCES];

export const METHOD_LABELS: Record<MoneyMethod, string> = {
  cash: "ເງິນສົດ",
  transfer: "ເງິນໂອນ",
  unknown: "ບໍ່ລະບຸ",
};

export const SOURCE_LABELS: Record<MoneySource, string> = {
  order_payment: "ຮັບຊຳລະໃນອໍເດີ",
  shipment: "ຮັບເງິນຕອນສົ່ງມອບ",
  cod: "ຮັບຍອດ COD",
  deposit: "ມັດຈຳສັ່ງຜະລິດ",
  design_deposit: "ມັດຈຳອອກແບບ",
  other_income: "ລາຍຮັບອື່ນ",
  factory_payment: "ຈ່າຍໂຮງງານ",
  payroll: "ເງິນເດືອນພະນັກງານ",
  commission: "ຄ່າຄອມຕົວແທນ",
  profit_split: "ໂອນແບ່ງກຳໄລ",
  expense: "ລາຍຈ່າຍອື່ນ",
};

export const KIND_LABELS: Record<MoneyAccountKind, string> = { cash: "ເງິນສົດ", bank: "ບັນຊີທະນາຄານ" };

// The roles that receive customer payments on the order page.
export const RECEIVING_ROLES = ["superadmin", "admin", "manager", "staff", "accountant"] as const;

export const MAX_ENTRY_LAK = 1_000_000_000_000;
const DATE = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;

export function isDateKey(value: unknown): value is string {
  return typeof value === "string" && DATE.test(value) && !Number.isNaN(Date.parse(`${value}T00:00:00Z`));
}

/** Half-open timestamp range [from 00:00, day after `to` 00:00) in Vientiane time. */
export function vientianeRange(from: string, to: string) {
  const end = new Date(`${to}T00:00:00Z`);
  end.setUTCDate(end.getUTCDate() + 1);
  return { start: `${from}T00:00:00+07:00`, end: `${end.toISOString().slice(0, 10)}T00:00:00+07:00` };
}

export function normalizeMethod(value: unknown): MoneyMethod {
  return value === "cash" || value === "transfer" ? value : "unknown";
}

export function normalizeSource(value: unknown, direction: MoneyDirection = "in"): MoneySource {
  const sources: MoneySource[] = direction === "in" ? MONEY_SOURCES : OUTFLOW_SOURCES;
  return sources.includes(value as MoneySource) ? (value as MoneySource) : sources[sources.length - 1];
}

const emptyMethods = (): Record<MoneyMethod, number> => ({ cash: 0, transfer: 0, unknown: 0 });

type SummaryRow = Pick<MoneyFlowRow, "source" | "method" | "amount"> & { account_id?: string | null };

/** Totals of money-in or money-out rows by method, by source and by account. */
export function summarizeFlows(rows: SummaryRow[]): MoneySummary {
  const bySource = Object.fromEntries(ALL_SOURCES.map((source) => [source, emptyMethods()])) as MoneySummary["bySource"];
  const byMethod = emptyMethods();
  const byAccount: Record<string, number> = {};
  let total = 0;
  for (const row of rows) {
    const amount = Number(row.amount) || 0;
    const method = normalizeMethod(row.method);
    const source = ALL_SOURCES.includes(row.source) ? row.source : "other_income";
    const account = row.account_id || "";
    byMethod[method] += amount;
    bySource[source][method] += amount;
    byAccount[account] = (byAccount[account] || 0) + amount;
    total += amount;
  }
  return { total, count: rows.length, byMethod, bySource, byAccount };
}

export const summarizeInflows = summarizeFlows;

/** Money received per order, split by method. */
export type OrderReceipt = Record<MoneyMethod, number>;

// Cash and transfer totals are for the owner only: the sales-profit report
// shows them to a superadmin and hides them from managers and accountants.
export const ORDER_RECEIPT_ROLES = ["superadmin"] as const;

/** Adds money-in rows up per order; rows without an order are skipped. */
export function sumReceiptsByOrder(rows: { order_id: string | null; method: unknown; amount: number | string }[]): Record<string, OrderReceipt> {
  const byOrder: Record<string, OrderReceipt> = {};
  for (const row of rows) {
    if (!row.order_id) continue;
    const receipt = (byOrder[row.order_id] ??= emptyMethods());
    receipt[normalizeMethod(row.method)] += Number(row.amount) || 0;
  }
  return byOrder;
}

type BalanceEntry = Pick<MoneyAccountEntry, "entry_type" | "from_account_id" | "to_account_id" | "amount_lak" | "occurred_at" | "cancelled_at">;
type BalanceFlow = { account_id: string | null; amount: number; occurred_at: string; direction: MoneyDirection };
type BalanceCount = Pick<MoneyCashCount, "account_id" | "counted_lak" | "counted_at" | "cancelled_at">;

/**
 * Each account's balance. The base is what the account held at a known
 * moment: its opening balance, or a later count of the money. Only flows and
 * transfers from that moment on are added to it; without a base, everything
 * tagged to the account counts. Cancelled entries and counts, and rows
 * without an account, are ignored.
 */
export function computeAccountBalances(accountIds: string[], entries: BalanceEntry[], flows: BalanceFlow[], cashCounts: BalanceCount[] = []): MoneyAccountBalance[] {
  const live = entries.filter((entry) => !entry.cancelled_at);
  const balances = new Map<string, MoneyAccountBalance>(accountIds.map((id) => [id, {
    account_id: id, base_kind: null, base: 0, base_at: null, inflow: 0, outflow: 0, transfer_in: 0, transfer_out: 0, balance: 0,
  }]));
  const setBase = (row: MoneyAccountBalance | undefined, kind: "opening" | "count", amount: number, at: string) => {
    if (!row || (row.base_at && Date.parse(at) < Date.parse(row.base_at))) return;
    row.base_kind = kind; row.base = Number(amount) || 0; row.base_at = at;
  };
  for (const entry of live) {
    if (entry.entry_type === "opening") setBase(balances.get(entry.to_account_id), "opening", entry.amount_lak, entry.occurred_at);
  }
  for (const count of cashCounts) {
    if (!count.cancelled_at) setBase(balances.get(count.account_id), "count", count.counted_lak, count.counted_at);
  }
  const counts = (row: MoneyAccountBalance | undefined, at: string): row is MoneyAccountBalance =>
    !!row && (!row.base_at || Date.parse(at) >= Date.parse(row.base_at));
  for (const entry of live) {
    if (entry.entry_type !== "transfer") continue;
    const amount = Number(entry.amount_lak) || 0;
    const to = balances.get(entry.to_account_id);
    const from = entry.from_account_id ? balances.get(entry.from_account_id) : undefined;
    if (counts(to, entry.occurred_at)) to.transfer_in += amount;
    if (counts(from, entry.occurred_at)) from.transfer_out += amount;
  }
  for (const flow of flows) {
    const row = flow.account_id ? balances.get(flow.account_id) : undefined;
    if (!counts(row, flow.occurred_at)) continue;
    if (flow.direction === "in") row.inflow += Number(flow.amount) || 0;
    else row.outflow += Number(flow.amount) || 0;
  }
  return [...balances.values()].map((row) => ({
    ...row,
    balance: row.base + row.inflow - row.outflow + row.transfer_in - row.transfer_out,
  }));
}

const SOURCE_KEY = /^(payment|deposit|design-deposit|income):[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** A money-in row id from money_inflow_v, e.g. payment:<uuid>. */
export function isSourceKey(value: unknown): value is string {
  return typeof value === "string" && SOURCE_KEY.test(value);
}

const UUID_PART = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";
const MONTH_PART = "[1-9][0-9]{3}-(0[1-9]|1[0-2])";
const OUTFLOW_KEY = new RegExp(`^((factory|commission|expense):${UUID_PART}|payroll:${MONTH_PART}|payslip:${UUID_PART}:(cash|transfer)|profit-split:${MONTH_PART}:${UUID_PART})$`);

/** A money-out row id from money_outflow_v, e.g. factory:<uuid> or payroll:2026-11. */
export function isOutflowKey(value: unknown): value is string {
  return typeof value === "string" && OUTFLOW_KEY.test(value);
}

const trimmed = (value: unknown, max: number) => {
  const text = typeof value === "string" ? value.trim() : "";
  return text.length > max ? null : text;
};

/** Validates an account form; returns the clean row or a Lao error message. */
export function validateAccountInput(input: Record<string, unknown>): { value: MoneyAccountInput } | { error: string } {
  const kind = input.kind;
  if (kind !== "cash" && kind !== "bank") return { error: "ກະລຸນາເລືອກປະເພດບັນຊີ" };
  const name = trimmed(input.name, 80);
  if (!name) return { error: name === null ? "ຊື່ບັນຊີຍາວເກີນ 80 ຕົວ" : "ກະລຸນາປ້ອນຊື່ບັນຊີ" };
  const bankName = trimmed(input.bank_name, 80);
  const accountNumber = trimmed(input.account_number, 60);
  const holder = trimmed(input.account_holder, 120);
  const note = trimmed(input.note, 500);
  if (bankName === null || accountNumber === null || holder === null || note === null) return { error: "ຂໍ້ຄວາມຍາວເກີນກຳນົດ" };
  if (kind === "bank" && !bankName) return { error: "ກະລຸນາປ້ອນຊື່ທະນາຄານ" };
  if (accountNumber && !/^[0-9 -]+$/.test(accountNumber)) return { error: "ເລກບັນຊີໃຊ້ໄດ້ສະເພາະຕົວເລກ, ຍະຫວ່າງ ແລະ -" };
  const sortOrder = Number(input.sort_order ?? 100);
  if (!Number.isInteger(sortOrder) || Math.abs(sortOrder) > 1_000_000) return { error: "ລຳດັບຕ້ອງເປັນຈຳນວນເຕັມ" };
  return {
    value: {
      kind,
      name,
      bank_name: kind === "bank" ? bankName : null,
      account_number: kind === "bank" ? accountNumber || null : null,
      account_holder: kind === "bank" ? holder || null : null,
      note: note || null,
      sort_order: sortOrder,
      is_active: input.is_active !== false,
    },
  };
}

export function accountLabel(account: Pick<MoneyAccount, "kind" | "name" | "bank_name" | "account_number"> | undefined | null) {
  if (!account) return "-";
  if (account.kind === "cash") return account.name;
  const detail = [account.bank_name, account.account_number].filter(Boolean).join(" · ");
  return detail && detail !== account.name ? `${account.name} (${detail})` : account.name;
}

export function moneyAccountsError(message: string | undefined) {
  const text = message || "";
  // Later phases first: their errors can name the earlier objects too.
  if (/money_cash_counts/.test(text) && /does not exist|Could not find/.test(text)) {
    return `ກະລຸນາລັນ ${MONEY_CASH_COUNTS_MIGRATION} ໃນ Supabase SQL Editor ກ່ອນ`;
  }
  if (/money_outflow_(v|tags)/.test(text) && /does not exist|Could not find/.test(text)) {
    return `ກະລຸນາລັນ ${MONEY_OUTFLOWS_MIGRATION} ໃນ Supabase SQL Editor ກ່ອນ`;
  }
  if (/money_inflow_tags|account_id/.test(text) && /does not exist|Could not find/.test(text)) {
    return `ກະລຸນາລັນ ${MONEY_INFLOW_TAGS_MIGRATION} ໃນ Supabase SQL Editor ກ່ອນ`;
  }
  if (/money_accounts|money_account_entries|money_inflow_v/.test(text) && /does not exist|Could not find/.test(text)) {
    return `ກະລຸນາລັນ ${MONEY_ACCOUNTS_MIGRATION} ໃນ Supabase SQL Editor ກ່ອນ`;
  }
  if (text.includes("money_account_entries_one_opening_idx")) return "ບັນຊີນີ້ມີຍອດຍົກມາແລ້ວ ກະລຸນາຍົກເລີກອັນເກົ່າກ່ອນ";
  if (text.includes("violates foreign key")) return "ບໍ່ພົບບັນຊີທີ່ເລືອກ";
  return text || "ເກີດຂໍ້ຜິດພາດ";
}
