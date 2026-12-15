// Rows for the profit-split exports (Excel workbooks and the printable/PDF
// report) and for a fund's ledger, which the fund page shows the same way.
import {
  MOVEMENT_LABELS,
  formatProfitSplitDate,
  laoMonthName,
  monthLabel,
  monthStatusText,
  type FundBalance,
  type MovementKind,
  type ProfitFund,
  type ProfitSplitMonth,
  type ProfitSplitMovement,
} from "@/lib/profit-split";

export type Cell = string | number | null;
export type Sheet = { name: string; rows: Cell[][]; widths: number[] };
/** Same shape as the reports' printable document. */
export type PrintableReport = { title: string; subtitle: string; summary: { label: string; value: string }[]; headers: string[]; rows: string[][] };

export type FundLedgerLine = { month_key: string; amount_lak: number; percent: number; transferred_at: string | null; transfer_ref: string | null; slip_path: string | null };
export type FundLedgerRow = {
  key: string;
  date: string;
  kind: "allocation" | MovementKind;
  kindLabel: string;
  amount: number;
  title: string;
  detail: string | null;
  slipPath: string | null;
  cancelled: boolean;
  movement: ProfitSplitMovement | null;
  pendingTransfer: boolean;
  /** Balance after this row; a cancelled row leaves it unchanged. */
  runningBalance: number;
};

const n = (value: number) => Math.round(value).toLocaleString("en-US");
const pct = (value: number) => `${Number(value).toLocaleString("en-US", { maximumFractionDigits: 2 })}%`;

export function lastDayOfMonth(monthKey: string) {
  const [year, month] = monthKey.split("-").map(Number);
  return `${monthKey}-${String(new Date(Date.UTC(year, month, 0)).getUTCDate()).padStart(2, "0")}`;
}

/**
 * One fund's ledger, oldest first: each month's share (dated the month's
 * last day, before that day's movements) and every movement.
 */
export function buildFundLedgerRows(lines: FundLedgerLine[], movements: ProfitSplitMovement[], fundName: (id: string | null) => string): FundLedgerRow[] {
  const items = [
    ...lines.map((line) => ({
      sortKey: `${lastDayOfMonth(line.month_key)}|0|${line.month_key}`,
      row: {
        key: `line-${line.month_key}`,
        date: lastDayOfMonth(line.month_key),
        kind: "allocation" as const,
        kindLabel: "ແບ່ງເຂົ້າ",
        amount: line.amount_lak,
        title: `ແບ່ງກຳໄລ ${monthLabel(line.month_key)} (${pct(line.percent)})`,
        detail: line.transferred_at ? `ໂອນແລ້ວ ${formatProfitSplitDate(line.transferred_at)}${line.transfer_ref ? ` · ${line.transfer_ref}` : ""}` : null,
        slipPath: line.slip_path,
        cancelled: false,
        movement: null,
        pendingTransfer: !line.transferred_at,
      },
    })),
    ...movements.map((movement) => ({
      sortKey: `${movement.occurred_on}|1|${movement.created_at}`,
      row: {
        key: movement.id,
        date: movement.occurred_on,
        kind: movement.kind,
        kindLabel: MOVEMENT_LABELS[movement.kind],
        amount: movement.amount_lak,
        title: movement.title,
        detail: [
          movement.kind === "move_out" ? `ໄປ ${fundName(movement.counterpart_fund_id)}` : movement.kind === "move_in" ? `ຈາກ ${fundName(movement.counterpart_fund_id)}` : null,
          movement.note,
          movement.cancelled_at ? `ຍົກເລີກ ${formatProfitSplitDate(movement.cancelled_at)}${movement.cancel_reason ? ` · ${movement.cancel_reason}` : ""}` : null,
        ].filter(Boolean).join(" · ") || null,
        slipPath: movement.slip_path,
        cancelled: Boolean(movement.cancelled_at),
        movement,
        pendingTransfer: false,
      },
    })),
  ].sort((a, b) => a.sortKey.localeCompare(b.sortKey));

  let running = 0;
  return items.map(({ row }) => {
    if (!row.cancelled) running += row.amount;
    return { ...row, runningBalance: running };
  });
}

/** Funds shown as columns for a year: active ones and any its months used. */
export function yearColumns(funds: ProfitFund[], months: ProfitSplitMonth[], year: number) {
  const used = new Set(months.filter((month) => month.month_key.startsWith(`${year}-`)).flatMap((month) => month.lines.map((line) => line.fund_id)));
  return funds.filter((fund) => fund.is_active || used.has(fund.id));
}

export function buildYearExport(input: {
  year: number;
  funds: ProfitFund[];
  months: ProfitSplitMonth[];
  balances: FundBalance[];
  movements: ProfitSplitMovement[];
}) {
  const { year, funds, balances, movements } = input;
  const columns = yearColumns(funds, input.months, year);
  const byKey = new Map(input.months.map((month) => [month.month_key, month]));
  const fundName = (id: string | null) => funds.find((fund) => fund.id === id)?.name ?? "-";
  const yearMonths = Array.from({ length: 12 }, (_, index) => {
    const key = `${year}-${String(index + 1).padStart(2, "0")}`;
    return { key, month: index + 1, data: byKey.get(key) ?? null };
  });
  const split = yearMonths.filter((row) => row.data);
  const share = (month: ProfitSplitMonth | null, fundId: string) => month?.lines.find((line) => line.fund_id === fundId)?.amount_lak ?? null;
  const totalNet = split.reduce((sum, row) => sum + (row.data?.net_profit_lak ?? 0), 0);
  const totalSplit = split.reduce((sum, row) => sum + (row.data?.allocatable_lak ?? 0), 0);
  const fundTotals = columns.map((fund) => split.reduce((sum, row) => sum + (share(row.data, fund.id) ?? 0), 0));
  const pendingLines = split.flatMap((row) => row.data?.lines.filter((line) => !line.transferred_at) ?? []);

  const summarySheet: Cell[][] = [
    ["ເດືອນ", "ກຳໄລສຸດທິ", "ຫັກຂາດທຶນຍົກມາ", "ຍອດແບ່ງ", ...columns.map((fund) => fund.name), "ຂາດທຶນຍົກໄປ", "ສະຖານະ", "ແຫຼ່ງກຳໄລ", "ໝາຍເຫດ"],
    ...yearMonths.map(({ month, data }) => data ? [
      laoMonthName(month), data.net_profit_lak, data.carried_in_lak, data.allocatable_lak,
      ...columns.map((fund) => share(data, fund.id)),
      data.carried_out_lak, monthStatusText(data),
      data.source === "manual" ? `ປ້ອນເອງ: ${data.manual_reason ?? ""}` : "ຈາກລະບົບ",
      data.note,
    ] : [laoMonthName(month), null, null, null, ...columns.map(() => null), null, "ຍັງບໍ່ແບ່ງ", null, null]),
    ["ລວມ", totalNet, null, totalSplit, ...fundTotals, null, null, null, null],
  ];

  const transferSheet: Cell[][] = [
    ["ເດືອນ", "ກອງທຶນ", "%", "ຈຳນວນ", "ສະຖານະ", "ວັນທີໂອນ", "ເລກອ້າງອີງ", "ໝາຍເຫດ", "ມີສະລິບ"],
    ...split.flatMap(({ key, data }) => (data?.lines ?? []).map((line) => [
      monthLabel(key), line.fund_name, line.percent, line.amount_lak,
      line.transferred_at ? "ໂອນແລ້ວ" : "ລໍຖ້າໂອນ",
      line.transferred_at ? formatProfitSplitDate(line.transferred_at) : null,
      line.transfer_ref ?? null, line.transfer_note ?? null, line.slip_path ? "ມີ" : null,
    ])),
  ];

  const movementSheet: Cell[][] = [
    ["ວັນທີ", "ກອງທຶນ", "ປະເພດ", "ລາຍການ", "ເຂົ້າ", "ອອກ", "ກອງຄູ່", "ໝາຍເຫດ", "ສະຖານະ", "ຜູ້ບັນທຶກ"],
    ...movements.map((movement) => [
      formatProfitSplitDate(movement.occurred_on), fundName(movement.fund_id), MOVEMENT_LABELS[movement.kind], movement.title,
      movement.amount_lak > 0 ? movement.amount_lak : null, movement.amount_lak < 0 ? -movement.amount_lak : null,
      movement.counterpart_fund_id ? fundName(movement.counterpart_fund_id) : null, movement.note,
      movement.cancelled_at ? `ຍົກເລີກ${movement.cancel_reason ? `: ${movement.cancel_reason}` : ""}` : "ປົກກະຕິ",
      movement.created_by_name,
    ]),
  ];

  const balanceByFund = new Map(balances.map((row) => [row.fund_id, row]));
  const balanceSheet: Cell[][] = [
    ["ກອງທຶນ", "% ປັດຈຸບັນ", "ແບ່ງເຂົ້າທັງໝົດ", "ໂອນແລ້ວ", "ເຕີມ/ຍ້າຍເຂົ້າ", "ໃຊ້/ຍ້າຍອອກ", "ຍອດຄົງເຫຼືອ", "ເປົ້າໝາຍ", "% ຂອງເປົ້າ", "ບັນຊີປາຍທາງ", "ສະຖານະ"],
    ...funds.map((fund) => {
      const row = balanceByFund.get(fund.id);
      const balance = row?.balance_lak ?? 0;
      return [
        fund.name, fund.percent, row?.allocated_lak ?? 0, row?.transferred_lak ?? 0, row?.moved_in_lak ?? 0, row?.moved_out_lak ?? 0,
        balance, fund.goal_lak, fund.goal_lak ? Math.round((Math.max(balance, 0) / fund.goal_lak) * 10000) / 100 : null,
        fund.account_label ?? null, fund.is_active ? "ເປີດໃຊ້" : "ປິດໃຊ້",
      ];
    }),
  ];

  const sheets: Sheet[] = [
    { name: `ສະຫຼຸບ ${year}`, rows: summarySheet, widths: [12, 14, 14, 14, ...columns.map(() => 16), 14, 24, 24, 24] },
    { name: "ລາຍການໂອນ", rows: transferSheet, widths: [16, 20, 8, 14, 12, 12, 18, 24, 10] },
    { name: "ການເຄື່ອນໄຫວ", rows: movementSheet, widths: [12, 20, 14, 28, 14, 14, 20, 24, 18, 18] },
    { name: "ຍອດກອງທຶນ", rows: balanceSheet, widths: [20, 10, 16, 14, 14, 14, 16, 16, 10, 24, 10] },
  ];

  const printable: PrintableReport = {
    title: `ສະຫຼຸບການແບ່ງກຳໄລ ປີ ${year}`,
    subtitle: `ແບ່ງແລ້ວ ${split.length} / 12 ເດືອນ · ສັດສ່ວນ: ${columns.map((fund) => `${fund.name} ${pct(fund.percent)}`).join(", ")}`,
    summary: [
      { label: "ກຳໄລສຸດທິທັງປີ", value: `₭ ${n(totalNet)}` },
      { label: "ຍອດແບ່ງທັງປີ", value: `₭ ${n(totalSplit)}` },
      { label: "ລໍຖ້າໂອນ", value: `₭ ${n(pendingLines.reduce((sum, line) => sum + line.amount_lak, 0))}` },
      { label: "ຂາດທຶນຍົກໄປ (ທ້າຍປີ)", value: `₭ ${n(split.at(-1)?.data?.carried_out_lak ?? 0)}` },
    ],
    headers: ["ເດືອນ", "ກຳໄລສຸດທິ", "ຫັກຂາດທຶນ", ...columns.map((fund) => `${fund.name} (${pct(fund.percent)})`), "ສະຖານະ"],
    rows: [
      ...yearMonths.map(({ month, data }) => data ? [
        laoMonthName(month), n(data.net_profit_lak), data.carried_in_lak ? n(data.carried_in_lak) : "-",
        ...columns.map((fund) => {
          const line = data.lines.find((item) => item.fund_id === fund.id);
          return line ? `${n(line.amount_lak)}${line.transferred_at ? " ✓" : ""}` : "-";
        }),
        monthStatusText(data),
      ] : [laoMonthName(month), "-", "-", ...columns.map(() => "-"), "ຍັງບໍ່ແບ່ງ"]),
      ["ລວມ", n(totalNet), "", ...fundTotals.map(n), ""],
    ],
  };

  return { sheets, printable, fileBase: `profit-split-${year}` };
}

export function buildFundExport(input: { fund: ProfitFund; balance: FundBalance | null; rows: FundLedgerRow[] }) {
  const { fund, balance, rows } = input;
  const sheet: Cell[][] = [
    ["ວັນທີ", "ປະເພດ", "ລາຍການ", "ລາຍລະອຽດ", "ເຂົ້າ", "ອອກ", "ຄົງເຫຼືອ", "ສະຖານະ"],
    ...rows.map((row) => [
      formatProfitSplitDate(row.date), row.kindLabel, row.title, row.detail,
      row.amount > 0 ? row.amount : null, row.amount < 0 ? -row.amount : null, row.runningBalance,
      row.cancelled ? "ຍົກເລີກ" : row.pendingTransfer ? "ລໍຖ້າໂອນ" : "ປົກກະຕິ",
    ]),
  ];
  const safeName = fund.name.replace(/[\\/?*[\]:]/g, " ").slice(0, 31) || "ກອງທຶນ";
  const printable: PrintableReport = {
    title: `ບັນຊີກອງທຶນ: ${fund.name}`,
    subtitle: [fund.account_label ? `ບັນຊີປາຍທາງ ${fund.account_label}` : null, `ສັດສ່ວນ ${pct(fund.percent)}`, fund.goal_lak ? `ເປົ້າໝາຍ ₭ ${n(fund.goal_lak)}` : null].filter(Boolean).join(" · "),
    summary: [
      { label: "ຍອດຄົງເຫຼືອ", value: `₭ ${n(balance?.balance_lak ?? 0)}` },
      { label: "ແບ່ງເຂົ້າ", value: `₭ ${n(balance?.allocated_lak ?? 0)}` },
      { label: "ເຕີມ/ຍ້າຍເຂົ້າ", value: `₭ ${n(balance?.moved_in_lak ?? 0)}` },
      { label: "ໃຊ້/ຍ້າຍອອກ", value: `₭ ${n(balance?.moved_out_lak ?? 0)}` },
    ],
    headers: ["ວັນທີ", "ປະເພດ", "ລາຍການ", "ເຂົ້າ", "ອອກ", "ຄົງເຫຼືອ"],
    rows: rows.map((row) => [
      formatProfitSplitDate(row.date),
      `${row.kindLabel}${row.cancelled ? " (ຍົກເລີກ)" : ""}`,
      [row.title, row.detail, row.pendingTransfer ? "ລໍຖ້າໂອນ" : null].filter(Boolean).join(" · "),
      row.amount > 0 ? n(row.amount) : "",
      row.amount < 0 ? n(-row.amount) : "",
      n(row.runningBalance),
    ]),
  };
  return { sheets: [{ name: safeName, rows: sheet, widths: [12, 14, 32, 32, 14, 14, 16, 12] }] as Sheet[], printable, fileBase: `profit-split-fund-${fund.name}` };
}
