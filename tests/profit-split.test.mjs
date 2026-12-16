import assert from "node:assert/strict";
import test from "node:test";
import {
  currentMonthKey,
  isSlipPath,
  monthLabel,
  monthTimestampRange,
  resolveMonthOutcome,
  shiftMonthKey,
  splitProfit,
  validateFunds,
} from "../lib/profit-split.ts";

const fund = (id, name, percent, sort_order, extra = {}) => ({ id, name, percent, goal_lak: null, color: "indigo", sort_order, is_active: true, ...extra });
const SHEET_FUNDS = [
  fund("factory", "ກອງທຶນໂຮງງານ", 30, 1, { goal_lak: 400000000 }),
  fund("reserve", "ເງິນສຳຮອງສຸກເສີນ", 10, 2),
  fund("family", "ເງິນເດືອນຄອບຄົວ", 50, 3),
  fund("happy", "ເງິນຄວາມສຸກ", 10, 4),
];
const settings = (remainder = "family", unit = 1000) => ({ rounding_unit_lak: unit, remainder_fund_id: remainder });
const amounts = (lines) => Object.fromEntries(lines.map((line) => [line.fund_id, line.amount_lak]));

test("splits the sheet's January the same way the sheet does", () => {
  assert.deepEqual(amounts(splitProfit(3400000, SHEET_FUNDS, settings())), {
    factory: 1020000, reserve: 340000, family: 1700000, happy: 340000,
  });
});

test("rounds each share down and gives what is left to the remainder fund", () => {
  const lines = splitProfit(3456789, SHEET_FUNDS, settings());
  assert.deepEqual(amounts(lines), { factory: 1037000, reserve: 345000, family: 1729789, happy: 345000 });
  assert.equal(lines.reduce((sum, line) => sum + line.amount_lak, 0), 3456789);
});

test("falls back to the largest fund when the remainder fund is inactive or unset", () => {
  const funds = SHEET_FUNDS.map((item) => (item.id === "happy" ? { ...item, is_active: false } : item.id === "family" ? { ...item, percent: 60 } : item));
  const lines = splitProfit(1000999, funds, settings("happy"));
  assert.equal(lines.some((line) => line.fund_id === "happy"), false);
  assert.equal(amounts(lines).family, 600000 + 999);
  assert.equal(amounts(splitProfit(1000999, SHEET_FUNDS, settings(null))).family, 500000 + 999);
});

test("keeps exact kip when rounding is off, and handles large totals", () => {
  const lines = splitProfit(9_000_000_000_001, SHEET_FUNDS, settings("family", 1));
  assert.equal(lines.reduce((sum, line) => sum + line.amount_lak, 0), 9_000_000_000_001);
  assert.equal(amounts(lines).factory, 2_700_000_000_000);
});

test("nothing to split gives no lines", () => {
  assert.deepEqual(splitProfit(0, SHEET_FUNDS, settings()), []);
  assert.throws(() => splitProfit(-1, SHEET_FUNDS, settings()));
});

test("active funds must add up to exactly 100%", () => {
  assert.equal(validateFunds(SHEET_FUNDS), null);
  assert.match(validateFunds(SHEET_FUNDS.map((item) => (item.id === "happy" ? { ...item, is_active: false } : item))), /90/);
  assert.equal(validateFunds([fund("a", "A", 33.33, 1), fund("b", "B", 33.33, 2), fund("c", "C", 33.34, 3)]), null);
  assert.match(validateFunds([fund("a", "A", 33.333, 1), fund("b", "B", 66.667, 2)]), /2 ຕຳແໜ່ງ/);
  assert.match(validateFunds([fund("a", "A", 50, 1), fund("b", " a ", 50, 2)]), /ຊ້ຳ/);
  assert.match(validateFunds([fund("a", "A", 100, 1, { goal_lak: 0 })]), /ເປົ້າໝາຍ/);
});

test("profit after an earlier loss pays the loss back first", () => {
  assert.deepEqual(resolveMonthOutcome(3400000, 0, null), { allocatableLak: 3400000, carriedOutLak: 0, outcome: "allocated" });
  assert.deepEqual(resolveMonthOutcome(3400000, 400000, null), { allocatableLak: 3000000, carriedOutLak: 0, outcome: "allocated" });
  assert.deepEqual(resolveMonthOutcome(300000, 400000, null), { allocatableLak: 0, carriedOutLak: 100000, outcome: "allocated" });
});

test("a loss month carries its loss or is skipped", () => {
  assert.equal(resolveMonthOutcome(-500000, 0, null), null);
  assert.deepEqual(resolveMonthOutcome(-500000, 200000, "carry"), { allocatableLak: 0, carriedOutLak: 700000, outcome: "carry" });
  // Skipping ignores this month's loss but keeps the earlier one.
  assert.deepEqual(resolveMonthOutcome(-500000, 200000, "skip"), { allocatableLak: 0, carriedOutLak: 200000, outcome: "skip" });
});

test("month keys step across years and bound the Vientiane month", () => {
  assert.equal(shiftMonthKey("2026-12", 1), "2027-01");
  assert.equal(shiftMonthKey("2027-01", -1), "2026-12");
  assert.deepEqual(monthTimestampRange("2026-12"), { start: "2026-12-01T00:00:00+07:00", endExclusive: "2027-01-01T00:00:00+07:00" });
  // 2026-12-31 18:00 UTC is already January 1 in Vientiane.
  assert.equal(currentMonthKey(new Date("2026-12-31T18:00:00Z")), "2027-01");
  assert.equal(monthLabel("2027-01"), "ມັງກອນ 2027");
});

test("only slip paths the app makes are accepted", () => {
  assert.equal(isSlipPath("transfers/2027-01/0b6f3c2e-1d2a-4f5b-9c8d-7e6f5a4b3c2d.jpg"), true);
  assert.equal(isSlipPath("movements/2027-01/0b6f3c2e-1d2a-4f5b-9c8d-7e6f5a4b3c2d.webp"), true);
  assert.equal(isSlipPath("../orders/0b6f3c2e-1d2a-4f5b-9c8d-7e6f5a4b3c2d.jpg"), false);
  assert.equal(isSlipPath("transfers/2027-01/x.jpg"), false);
  assert.equal(isSlipPath("transfers/2027-01/0b6f3c2e-1d2a-4f5b-9c8d-7e6f5a4b3c2d.pdf"), false);
  assert.equal(isSlipPath(null), false);
});
