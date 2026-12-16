import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import ts from "typescript";
import * as profitSplit from "../lib/profit-split.ts";

const { outputText } = ts.transpileModule(readFileSync(new URL("../lib/profit-split-export.ts", import.meta.url), "utf8"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
});
const compiled = { exports: {} };
new Function("require", "module", "exports", outputText)(name => {
  assert.equal(name, "@/lib/profit-split");
  return profitSplit;
}, compiled, compiled.exports);
const { buildFundExport, buildFundLedgerRows, buildYearExport, lastDayOfMonth } = compiled.exports;

const fund = (id, name, percent, sort_order, extra = {}) => ({ id, name, percent, goal_lak: null, color: "indigo", sort_order, is_active: true, account_label: null, ...extra });
const FUNDS = [fund("factory", "ກອງທຶນໂຮງງານ", 30, 1, { goal_lak: 400000000 }), fund("reserve", "ເງິນສຳຮອງ", 10, 2), fund("family", "ຄອບຄົວ", 50, 3), fund("happy", "ຄວາມສຸກ", 10, 4)];
const line = (fund_id, amount_lak, percent, extra = {}) => ({ fund_id, fund_name: fund_id, percent, amount_lak, transferred_at: null, transfer_ref: null, transfer_note: null, slip_path: null, ...extra });
const month = (month_key, extra = {}) => ({
  month_key, net_profit_lak: 3400000, source: "auto", manual_reason: null, breakdown: {}, carried_in_lak: 0, allocatable_lak: 3400000,
  carried_out_lak: 0, outcome: "allocated", note: null, created_by_name: "Owner", created_at: "2027-02-01T00:00:00Z",
  lines: [line("factory", 1020000, 30, { transferred_at: "2027-02-03T05:00:00Z", transfer_ref: "R1", slip_path: "transfers/x.jpg" }), line("reserve", 340000, 10), line("family", 1700000, 50), line("happy", 340000, 10)],
  ...extra,
});
const movement = (id, fund_id, kind, amount_lak, occurred_on, extra = {}) => ({
  id, group_id: id, fund_id, kind, amount_lak, counterpart_fund_id: null, occurred_on, title: `t-${id}`, note: null, slip_path: null,
  created_by_name: "Owner", created_at: `${occurred_on}T08:00:00Z`, cancelled_at: null, cancel_reason: null, ...extra,
});

test("month end dates", () => {
  assert.equal(lastDayOfMonth("2027-02"), "2027-02-28");
  assert.equal(lastDayOfMonth("2028-02"), "2028-02-29");
  assert.equal(lastDayOfMonth("2027-12"), "2027-12-31");
});

test("a fund ledger runs oldest first and skips cancelled rows in the balance", () => {
  const rows = buildFundLedgerRows(
    [
      { month_key: "2027-02", amount_lak: 340000, percent: 10, transferred_at: null, transfer_ref: null, slip_path: null },
      { month_key: "2027-01", amount_lak: 340000, percent: 10, transferred_at: "2027-02-02T03:00:00Z", transfer_ref: "A9", slip_path: null },
    ],
    [
      movement("m1", "happy", "withdraw", -300000, "2027-02-10"),
      movement("m2", "happy", "deposit", 50000, "2027-02-11", { cancelled_at: "2027-02-12T00:00:00Z", cancel_reason: "ຜິດ" }),
      movement("m3", "happy", "move_in", 10000, "2027-01-31", { counterpart_fund_id: "family" }),
    ],
    (id) => ({ family: "ຄອບຄົວ" })[id] ?? "-",
  );
  assert.deepEqual(rows.map((row) => [row.key, row.runningBalance]), [
    ["line-2027-01", 340000], ["m3", 350000], ["m1", 50000], ["m2", 50000], ["line-2027-02", 390000],
  ]);
  assert.match(rows[0].detail, /ໂອນແລ້ວ 02\/02\/2027 · A9/);
  assert.equal(rows[1].detail, "ຈາກ ຄອບຄົວ");
  assert.match(rows[3].detail, /ຍົກເລີກ 12\/02\/2027 · ຜິດ/);
  assert.equal(rows[4].pendingTransfer, true);
});

test("the year export covers all twelve months with totals", () => {
  const months = [
    month("2027-01"),
    month("2027-02", { net_profit_lak: -500000, allocatable_lak: 0, carried_out_lak: 500000, outcome: "carry", lines: [] }),
    month("2026-12"),
  ];
  const balances = FUNDS.map((item) => ({ fund_id: item.id, allocated_lak: 1, transferred_lak: 0, moved_in_lak: 0, moved_out_lak: 0, balance_lak: item.id === "factory" ? 4000000 : 1 }));
  const movements = [movement("m1", "happy", "withdraw", -300000, "2027-03-01"), movement("m2", "reserve", "move_out", -1000, "2027-03-02", { counterpart_fund_id: "factory" })];
  const report = buildYearExport({ year: 2027, funds: FUNDS, months, balances, movements });

  const [summary, transfers, moves, totals] = report.sheets;
  assert.equal(summary.rows.length, 1 + 12 + 1);
  assert.deepEqual(summary.rows[1].slice(0, 8), ["ມັງກອນ", 3400000, 0, 3400000, 1020000, 340000, 1700000, 340000]);
  assert.equal(summary.rows[2][9], "ຂາດທຶນ · ຍົກຍອດ 500,000");
  assert.equal(summary.rows[3][9], "ຍັງບໍ່ແບ່ງ");
  assert.deepEqual(summary.rows[13].slice(0, 5), ["ລວມ", 2900000, null, 3400000, 1020000]);
  assert.equal(transfers.rows.length, 1 + 4, "only 2027's lines");
  assert.deepEqual(transfers.rows[1].slice(4, 9), ["ໂອນແລ້ວ", "03/02/2027", "R1", null, "ມີ"]);
  assert.deepEqual(moves.rows[2].slice(1, 7), ["ເງິນສຳຮອງ", "ຍ້າຍອອກ", "t-m2", null, 1000, "ກອງທຶນໂຮງງານ"]);
  assert.deepEqual(totals.rows[1].slice(6, 9), [4000000, 400000000, 1]);
  assert.ok(summary.widths.length >= summary.rows[0].length);

  assert.equal(report.printable.rows.length, 13);
  assert.equal(report.printable.headers.length, report.printable.rows[0].length);
  assert.equal(report.printable.rows[0][3], "1,020,000 ✓");
  assert.equal(report.printable.summary[3].value, "₭ 500,000");
  assert.equal(report.fileBase, "profit-split-2027");
});

test("a fund export reads like a statement", () => {
  const rows = buildFundLedgerRows([{ month_key: "2027-01", amount_lak: 340000, percent: 10, transferred_at: null, transfer_ref: null, slip_path: null }],
    [movement("m1", "happy", "withdraw", -40000, "2027-02-01")], () => "-");
  const report = buildFundExport({ fund: fund("happy", "ຄວາມ/ສຸກ:", 10, 4), balance: { fund_id: "happy", allocated_lak: 340000, transferred_lak: 0, moved_in_lak: 0, moved_out_lak: 40000, balance_lak: 300000 }, rows });
  assert.equal(report.sheets[0].name, "ຄວາມ ສຸກ ", "sheet names drop characters Excel refuses");
  assert.deepEqual(report.sheets[0].rows[2].slice(4, 8), [null, 40000, 300000, "ປົກກະຕິ"]);
  assert.equal(report.printable.summary[0].value, "₭ 300,000");
  assert.deepEqual(report.printable.rows[0].slice(3), ["340,000", "", "340,000"]);
});
