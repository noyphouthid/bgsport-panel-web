// Profit split ("ແບ່ງກຳໄລ"): each month's net profit is divided into funds by
// percentage. Pure helpers only, shared by the API, the pages and the tests.
// The database function save_profit_split_month repeats resolveMonthOutcome's
// rules and is the one that counts; these give the preview the same answer.

export const PROFIT_SPLIT_MIGRATION = "20261218_profit_split.sql";
export const PROFIT_SPLIT_LEDGER_MIGRATION = "20261219_profit_split_ledger.sql";
export const PROFIT_SPLIT_SLIP_BUCKET = "profit-split-slips";
export const SLIP_MAX_BYTES = 5 * 1024 * 1024;
export const SLIP_TYPES = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" } as const;
const SLIP_PATH = /^(transfers|movements)\/[0-9]{4}-[0-9]{2}\/[0-9a-f-]{36}\.(jpg|png|webp)$/;

/** Only paths the app itself makes are accepted back from the browser. */
export function isSlipPath(value: unknown): value is string {
  return typeof value === "string" && SLIP_PATH.test(value);
}

export const FUND_COLORS = ["indigo", "amber", "sky", "rose", "violet", "orange", "slate"] as const;
export type FundColor = (typeof FUND_COLORS)[number];

export const ROUNDING_UNITS = [1, 100, 1000, 10000] as const;
export type RoundingUnit = (typeof ROUNDING_UNITS)[number];

export type ProfitFund = {
  id: string;
  name: string;
  percent: number;
  goal_lak: number | null;
  color: FundColor;
  sort_order: number;
  is_active: boolean;
  account_label?: string | null;
};

export type ProfitSplitSettings = {
  rounding_unit_lak: RoundingUnit;
  remainder_fund_id: string | null;
};

export type ProfitSplitLine = {
  fund_id: string;
  fund_name: string;
  percent: number;
  amount_lak: number;
};

export type DeficitChoice = "carry" | "skip";
export type MonthOutcome = "allocated" | "carry" | "skip";

export type NetProfitBreakdown = {
  recognized_profit_lak: number;
  recognized_order_count: number;
  manual_expense_lak: number;
  payroll_expense_lak: number;
  net_profit_lak: number;
};

export type ProfitSplitLineRow = ProfitSplitLine & {
  transferred_at: string | null;
  transfer_ref?: string | null;
  transfer_note?: string | null;
  slip_path?: string | null;
};

export type MovementKind = "withdraw" | "deposit" | "move_out" | "move_in";
export type MovementInput = "withdraw" | "deposit" | "move";

export const MOVEMENT_LABELS: Record<MovementKind, string> = {
  withdraw: "ຖອນໃຊ້",
  deposit: "ເຕີມເງິນເຂົ້າ",
  move_out: "ຍ້າຍອອກ",
  move_in: "ຍ້າຍເຂົ້າ",
};

export type ProfitSplitMovement = {
  id: string;
  group_id: string;
  fund_id: string;
  kind: MovementKind;
  amount_lak: number;
  counterpart_fund_id: string | null;
  occurred_on: string;
  title: string;
  note: string | null;
  slip_path: string | null;
  created_by_name: string;
  created_at: string;
  cancelled_at: string | null;
  cancel_reason: string | null;
};

export type FundBalance = {
  fund_id: string;
  allocated_lak: number;
  transferred_lak: number;
  moved_in_lak: number;
  moved_out_lak: number;
  balance_lak: number;
};

export type ProfitSplitMonth = {
  month_key: string;
  net_profit_lak: number;
  source: "auto" | "manual";
  manual_reason: string | null;
  breakdown: Partial<NetProfitBreakdown>;
  carried_in_lak: number;
  allocatable_lak: number;
  carried_out_lak: number;
  outcome: MonthOutcome;
  note: string | null;
  created_by_name: string;
  created_at: string;
  lines: ProfitSplitLineRow[];
};

const MONTH_KEY = /^[1-9][0-9]{3}-(0[1-9]|1[0-2])$/;
const vientianeMonth = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Vientiane", year: "numeric", month: "2-digit" });

export function isMonthKey(value: unknown): value is string {
  return typeof value === "string" && MONTH_KEY.test(value);
}

/** The business month (Asia/Vientiane) that `date` falls in. */
export function currentMonthKey(date = new Date()) {
  return vientianeMonth.format(date).slice(0, 7);
}

export function shiftMonthKey(monthKey: string, months: number) {
  const [year, month] = monthKey.split("-").map(Number);
  const index = year * 12 + (month - 1) + months;
  return `${Math.floor(index / 12)}-${String((index % 12) + 1).padStart(2, "0")}`;
}

/** Timestamps bounding a business month, for filtering timestamptz columns. */
export function monthTimestampRange(monthKey: string) {
  return { start: `${monthKey}-01T00:00:00+07:00`, endExclusive: `${shiftMonthKey(monthKey, 1)}-01T00:00:00+07:00` };
}

const LAO_MONTHS = ["ມັງກອນ", "ກຸມພາ", "ມີນາ", "ເມສາ", "ພຶດສະພາ", "ມິຖຸນາ", "ກໍລະກົດ", "ສິງຫາ", "ກັນຍາ", "ຕຸລາ", "ພະຈິກ", "ທັນວາ"];

export function monthLabel(monthKey: string) {
  const [year, month] = monthKey.split("-").map(Number);
  return `${LAO_MONTHS[month - 1] ?? monthKey} ${year}`;
}

export function laoMonthName(month: number) {
  return LAO_MONTHS[month - 1] ?? String(month);
}

/** Percent as basis points (30.25% → 3025); funds store at most two decimals. */
export function percentToBasisPoints(percent: number) {
  return Math.round(percent * 100);
}

/** Why a set of funds cannot be saved, or null when it can. */
export function validateFunds(funds: readonly Pick<ProfitFund, "name" | "percent" | "goal_lak" | "is_active">[]) {
  const active = funds.filter((fund) => fund.is_active);
  if (active.length === 0) return "ຕ້ອງມີຢ່າງໜ້ອຍ 1 ກອງທີ່ເປີດໃຊ້";
  for (const fund of funds) {
    const name = fund.name.trim();
    if (!name) return "ກະລຸນາໃສ່ຊື່ກອງທຶນ";
    if (name.length > 80) return "ຊື່ກອງທຶນຍາວເກີນ 80 ຕົວອັກສອນ";
    if (!Number.isFinite(fund.percent) || fund.percent < 0 || fund.percent > 100) return `% ຂອງ ${name} ຕ້ອງຢູ່ລະຫວ່າງ 0-100`;
    if (Math.abs(fund.percent * 100 - percentToBasisPoints(fund.percent)) > 1e-6) return `% ຂອງ ${name} ໃຊ້ທົດສະນິຍົມໄດ້ສູງສຸດ 2 ຕຳແໜ່ງ`;
    if (fund.goal_lak !== null && (!Number.isSafeInteger(fund.goal_lak) || fund.goal_lak <= 0)) return `ເປົ້າໝາຍຂອງ ${name} ຕ້ອງເປັນຈຳນວນເຕັມທີ່ຫຼາຍກວ່າ 0`;
  }
  const names = funds.map((fund) => fund.name.trim().toLowerCase());
  if (new Set(names).size !== names.length) return "ຊື່ກອງທຶນຊ້ຳກັນ";
  const total = active.reduce((sum, fund) => sum + percentToBasisPoints(fund.percent), 0);
  if (total !== 10000) return `ກອງທີ່ເປີດໃຊ້ຕ້ອງລວມໄດ້ 100% (ຕອນນີ້ ${(total / 100).toLocaleString("en-US")}%)`;
  return null;
}

/**
 * How a month's net profit meets the loss carried from earlier months.
 * A loss month (net < 0) needs a choice: carry its loss into next month, or
 * skip it so only the earlier loss carries on.
 */
export function resolveMonthOutcome(netProfitLak: number, carriedInLak: number, choice: DeficitChoice | null) {
  const afterDeficit = netProfitLak - carriedInLak;
  if (afterDeficit >= 0) return { allocatableLak: afterDeficit, carriedOutLak: 0, outcome: "allocated" as const };
  // A profitable month that does not cover the earlier loss only shrinks it.
  if (netProfitLak >= 0) return { allocatableLak: 0, carriedOutLak: -afterDeficit, outcome: "allocated" as const };
  if (choice === "carry") return { allocatableLak: 0, carriedOutLak: -afterDeficit, outcome: "carry" as const };
  if (choice === "skip") return { allocatableLak: 0, carriedOutLak: carriedInLak, outcome: "skip" as const };
  return null;
}

/**
 * Divide `allocatableLak` between the active funds. Each share is rounded
 * down to `rounding_unit_lak`; what rounding leaves goes to the remainder
 * fund (else the largest active fund), so the lines always add up exactly.
 */
export function splitProfit(allocatableLak: number, funds: readonly ProfitFund[], settings: ProfitSplitSettings): ProfitSplitLine[] {
  if (!Number.isSafeInteger(allocatableLak) || allocatableLak < 0) throw new Error("invalid_amount");
  const active = funds.filter((fund) => fund.is_active).sort((a, b) => a.sort_order - b.sort_order);
  if (allocatableLak === 0 || active.length === 0) return [];
  const unit = BigInt(settings.rounding_unit_lak);
  const total = BigInt(allocatableLak);
  const lines = active.map((fund) => {
    const share = (total * BigInt(percentToBasisPoints(fund.percent))) / BigInt(10000);
    return { fund_id: fund.id, fund_name: fund.name.trim(), percent: fund.percent, amount: (share / unit) * unit };
  });
  const remainder = total - lines.reduce((sum, line) => sum + line.amount, BigInt(0));
  const target = lines.find((line) => line.fund_id === settings.remainder_fund_id)
    ?? lines.reduce((largest, line) => (line.percent > largest.percent ? line : largest), lines[0]);
  target.amount += remainder;
  return lines.map(({ amount, ...line }) => ({ ...line, amount_lak: Number(amount) }));
}

export function profitSplitError(message: string | undefined) {
  const text = message || "";
  if (/profit_split_movements|profit_split_fund_balances|record_profit_split|cancel_profit_split|account_label|transfer_ref|slip_path|Bucket not found/.test(text) && /does not exist|Could not find|not found/.test(text)) {
    return `ກະລຸນາລັນ ${PROFIT_SPLIT_LEDGER_MIGRATION} ໃນ Supabase SQL Editor ກ່ອນ`;
  }
  if (/profit_split_(funds|months|lines|settings)|save_profit_split|reopen_profit_split/.test(text) && /does not exist|Could not find/.test(text)) {
    return `ກະລຸນາລັນ ${PROFIT_SPLIT_MIGRATION} ໃນ Supabase SQL Editor ກ່ອນ`;
  }
  if (text.includes("profit_split_forbidden")) return "ສະເພາະ superadmin ເທົ່ານັ້ນ";
  if (text.includes("month_exists")) return "ເດືອນນີ້ແບ່ງກຳໄລໄປແລ້ວ";
  if (text.includes("month_out_of_order")) return "ຕ້ອງແບ່ງກຳໄລຕາມລຳດັບເດືອນ ເດືອນຕໍ່ໄປຂອງເດືອນລ່າສຸດເທົ່ານັ້ນ";
  if (text.includes("month_in_future")) return "ຍັງບໍ່ຮອດເດືອນນີ້";
  if (text.includes("deficit_choice_required")) return "ເດືອນທີ່ຂາດທຶນ ຕ້ອງເລືອກວ່າຈະຍົກຍອດ ຫຼື ເວັ້ນເດືອນ";
  if (text.includes("lines_mismatch")) return "ຍອດແບ່ງບໍ່ກົງກັບກຳໄລ ກະລຸນາໂຫຼດໜ້າໃໝ່";
  if (text.includes("not_latest_month")) return "ເປີດຄືນໄດ້ສະເພາະເດືອນລ່າສຸດ";
  if (text.includes("month_transferred")) return "ເດືອນນີ້ມີການໂອນແລ້ວ ຕ້ອງຍົກເລີກການໂອນທຸກກອງກ່ອນ";
  if (text.includes("month_not_found")) return "ບໍ່ພົບເດືອນນີ້";
  if (text.includes("invalid_funds")) return "ຂໍ້ມູນກອງທຶນບໍ່ຖືກຕ້ອງ";
  if (text.includes("fund_in_use")) return "ກອງທີ່ມີປະຫວັດແລ້ວລຶບບໍ່ໄດ້ ໃຫ້ປິດການໃຊ້ງານແທນ";
  if (text.includes("balance_negative")) return "ຍອດຄົງເຫຼືອຂອງກອງບໍ່ພໍ (ຫ້າມຕິດລົບ)";
  if (text.includes("movement_not_found")) return "ບໍ່ພົບລາຍການນີ້ ຫຼື ຍົກເລີກໄປແລ້ວ";
  if (text.includes("invalid_target_fund")) return "ກະລຸນາເລືອກກອງປາຍທາງທີ່ບໍ່ແມ່ນກອງດຽວກັນ";
  if (text.includes("invalid_date")) return "ວັນທີບໍ່ຖືກຕ້ອງ (ຫ້າມເປັນວັນໃນອະນາຄົດ)";
  if (text.includes("invalid_amount")) return "ຈຳນວນເງິນບໍ່ຖືກຕ້ອງ";
  if (text.includes("fund_not_found")) return "ບໍ່ພົບກອງທຶນ";
  return text || "ເກີດຂໍ້ຜິດພາດ";
}

const vientianeDate = new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Vientiane", day: "2-digit", month: "2-digit", year: "numeric" });

/** dd/mm/yyyy in Vientiane, for a timestamp or a plain YYYY-MM-DD date. */
export function formatProfitSplitDate(value: string | null | undefined) {
  if (!value) return "-";
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    const [year, month, day] = value.split("-");
    return `${day}/${month}/${year}`;
  }
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "-" : vientianeDate.format(date);
}

/** What a split month came to, in words. */
export function monthStatusText(month: Pick<ProfitSplitMonth, "outcome" | "allocatable_lak" | "carried_out_lak" | "lines">) {
  const amount = (value: number) => value.toLocaleString("en-US");
  if (month.outcome === "carry") return `ຂາດທຶນ · ຍົກຍອດ ${amount(month.carried_out_lak)}`;
  if (month.outcome === "skip") return "ຂາດທຶນ · ເວັ້ນເດືອນ";
  if (month.allocatable_lak === 0) return month.carried_out_lak > 0 ? `ຫັກຂາດທຶນ · ເຫຼືອ ${amount(month.carried_out_lak)}` : "ບໍ່ມີຍອດແບ່ງ";
  const done = month.lines.filter((line) => line.transferred_at).length;
  return done === month.lines.length ? "ໂອນຄົບແລ້ວ" : `ແບ່ງແລ້ວ · ໂອນ ${done}/${month.lines.length}`;
}
