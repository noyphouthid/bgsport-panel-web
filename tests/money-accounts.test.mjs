import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import ts from "typescript";
import {
  accountLabel,
  computeAccountBalances,
  isOutflowKey,
  normalizeSource,
  readDenominations,
  summarizeFlows,
  sumReceiptsByOrder,
  isDateKey,
  isSourceKey,
  normalizeMethod,
  summarizeInflows,
  validateAccountInput,
  vientianeRange,
} from "../lib/money-accounts.ts";

function loadTs(path, dependencies = {}) {
  const { outputText } = ts.transpileModule(
    readFileSync(new URL(path, import.meta.url), "utf8"),
    { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } },
  );
  const compiled = { exports: {} };
  new Function("require", "module", "exports", outputText)((name) => dependencies[name], compiled, compiled.exports);
  return compiled.exports;
}

test("summarizes inflows by method and by source", () => {
  const summary = summarizeInflows([
    { source: "shipment", method: "cash", amount: 100000 },
    { source: "shipment", method: "transfer", amount: "250000" },
    { source: "order_payment", method: "unknown", amount: 50000 },
    { source: "cod", method: "weird", amount: 20000 },
  ]);
  assert.equal(summary.total, 420000);
  assert.equal(summary.count, 4);
  assert.deepEqual(summary.byMethod, { cash: 100000, transfer: 250000, unknown: 70000 });
  assert.deepEqual(summary.bySource.shipment, { cash: 100000, transfer: 250000, unknown: 0 });
  assert.equal(summary.bySource.cod.unknown, 20000);
  assert.equal(summary.bySource.deposit.cash, 0);
});

test("treats anything but cash or transfer as unknown", () => {
  assert.equal(normalizeMethod("cash"), "cash");
  assert.equal(normalizeMethod("transfer"), "transfer");
  assert.equal(normalizeMethod("other"), "unknown");
  assert.equal(normalizeMethod(null), "unknown");
});

test("builds a Vientiane range that includes the whole last day", () => {
  assert.deepEqual(vientianeRange("2026-12-01", "2026-12-31"), { start: "2026-12-01T00:00:00+07:00", end: "2027-01-01T00:00:00+07:00" });
  assert.deepEqual(vientianeRange("2026-02-28", "2026-02-28"), { start: "2026-02-28T00:00:00+07:00", end: "2026-03-01T00:00:00+07:00" });
});

test("accepts only real YYYY-MM-DD dates", () => {
  assert.equal(isDateKey("2026-12-23"), true);
  assert.equal(isDateKey("2026-13-01"), false);
  assert.equal(isDateKey("2026-1-01"), false);
  assert.equal(isDateKey(null), false);
});

test("validates a bank account and drops bank fields from a cash account", () => {
  const bank = validateAccountInput({ kind: "bank", name: " BCEL ຮ້ານ ", bank_name: "BCEL", account_number: "010-12 345", sort_order: 5 });
  assert.deepEqual(bank, { value: { kind: "bank", name: "BCEL ຮ້ານ", bank_name: "BCEL", account_number: "010-12 345", account_holder: null, note: null, sort_order: 5, is_active: true } });
  const cash = validateAccountInput({ kind: "cash", name: "ເງິນສົດ", bank_name: "X", account_number: "1", is_active: false });
  assert.equal(cash.value.bank_name, null);
  assert.equal(cash.value.account_number, null);
  assert.equal(cash.value.is_active, false);
});

test("rejects incomplete or invalid accounts", () => {
  assert.ok("error" in validateAccountInput({ kind: "safe", name: "x" }));
  assert.ok("error" in validateAccountInput({ kind: "cash", name: "  " }));
  assert.ok("error" in validateAccountInput({ kind: "bank", name: "BCEL" }));
  assert.ok("error" in validateAccountInput({ kind: "bank", name: "BCEL", bank_name: "BCEL", account_number: "abc" }));
  assert.ok("error" in validateAccountInput({ kind: "cash", name: "x".repeat(81) }));
  assert.ok("error" in validateAccountInput({ kind: "cash", name: "x", sort_order: 1.5 }));
});

test("labels accounts with their bank details", () => {
  assert.equal(accountLabel({ kind: "cash", name: "ເງິນສົດໜ້າຮ້ານ", bank_name: null, account_number: null }), "ເງິນສົດໜ້າຮ້ານ");
  assert.equal(accountLabel({ kind: "bank", name: "ຮ້ານ", bank_name: "BCEL", account_number: "0101" }), "ຮ້ານ (BCEL · 0101)");
  assert.equal(accountLabel(undefined), "-");
});

test("money pages are superadmin only and cannot be opened by permission overrides", () => {
  const permissions = loadTs("../lib/user-permissions.ts", { "@/lib/app-navigation": loadTs("../lib/app-navigation.ts") });
  const { canAccessPath } = loadTs("../lib/access-control.ts", { "@/lib/user-permissions": permissions });
  const allowAll = { access: { "/money": "allow", "/settings/bank-accounts": "allow" } };
  for (const path of ["/money", "/settings/bank-accounts"]) {
    assert.equal(canAccessPath(path, "superadmin"), true);
    for (const role of ["admin", "manager", "accountant", "staff"]) {
      assert.equal(canAccessPath(path, role, allowAll), false, `${role} ${path}`);
    }
  }
  // The other settings pages keep their existing access.
  assert.equal(canAccessPath("/settings/shop", "manager"), true);
});

test("totals money per account, with untagged rows under the empty key", () => {
  const summary = summarizeInflows([
    { source: "order_payment", method: "cash", amount: 100, account_id: "a" },
    { source: "order_payment", method: "transfer", amount: 50, account_id: "b" },
    { source: "cod", method: "unknown", amount: 30, account_id: null },
    { source: "deposit", method: "cash", amount: 20, account_id: "a" },
  ]);
  assert.deepEqual(summary.byAccount, { a: 120, b: 50, "": 30 });
});

test("accepts only money-in row ids from the view", () => {
  const id = "0f8fad5b-d9cb-469f-a165-70867728950e";
  for (const prefix of ["payment", "deposit", "design-deposit", "income"]) assert.equal(isSourceKey(`${prefix}:${id}`), true);
  assert.equal(isSourceKey(`refund:${id}`), false);
  assert.equal(isSourceKey(`payment:${id}x`), false);
  assert.equal(isSourceKey(`payment:${id.toUpperCase()}`), false);
  assert.equal(isSourceKey(42), false);
});

const entry = (fields) => ({ cancelled_at: null, from_account_id: null, ...fields });
const flow = (account_id, amount, occurred_at, direction) => ({ account_id, amount, occurred_at, direction });

test("balance is opening + in - out + transfers, from the opening time on", () => {
  const [cash, bank] = computeAccountBalances(["cash", "bank"], [
    entry({ entry_type: "opening", to_account_id: "cash", amount_lak: 1000, occurred_at: "2026-12-01T00:00:00+07:00" }),
    entry({ entry_type: "opening", to_account_id: "bank", amount_lak: 5000, occurred_at: "2026-12-01T00:00:00+07:00" }),
    entry({ entry_type: "transfer", from_account_id: "cash", to_account_id: "bank", amount_lak: 300, occurred_at: "2026-12-05T12:00:00+07:00" }),
  ], [
    flow("cash", 500, "2026-12-02T10:00:00+07:00", "in"),
    flow("cash", 200, "2026-12-03T10:00:00+07:00", "out"),
    flow("cash", 999, "2026-11-30T10:00:00+07:00", "in"),
    flow("bank", 100, "2026-12-04T10:00:00+07:00", "out"),
    flow(null, 777, "2026-12-04T10:00:00+07:00", "in"),
  ]);
  assert.deepEqual(cash, { account_id: "cash", base_kind: "opening", base: 1000, base_at: "2026-12-01T00:00:00+07:00", inflow: 500, outflow: 200, transfer_in: 0, transfer_out: 300, balance: 1000 });
  assert.equal(bank.balance, 5000 - 100 + 300);
});

test("without an opening balance everything tagged counts; cancelled entries never do", () => {
  const [cash] = computeAccountBalances(["cash"], [
    entry({ entry_type: "opening", to_account_id: "cash", amount_lak: 1000, occurred_at: "2026-12-01T00:00:00+07:00", cancelled_at: "2026-12-02T00:00:00Z" }),
  ], [flow("cash", 400, "2025-01-01T00:00:00Z", "in"), flow("cash", 600, "2026-12-20T00:00:00Z", "out")]);
  assert.equal(cash.base_at, null);
  assert.equal(cash.balance, -200);
});

test("totals money-out rows by their own sources", () => {
  const summary = summarizeFlows([
    { source: "factory_payment", method: "unknown", amount: 300, account_id: "bank" },
    { source: "payroll", method: "transfer", amount: 700, account_id: "bank" },
    { source: "expense", method: "cash", amount: 50, account_id: null },
  ]);
  assert.equal(summary.total, 1050);
  assert.equal(summary.bySource.payroll.transfer, 700);
  assert.deepEqual(summary.byAccount, { bank: 1000, "": 50 });
  assert.equal(normalizeSource("payroll", "out"), "payroll");
  assert.equal(normalizeSource("nonsense", "out"), "expense");
  assert.equal(normalizeSource("payroll", "in"), "other_income");
});

test("accepts only money-out row ids from the view", () => {
  const id = "0f8fad5b-d9cb-469f-a165-70867728950e";
  for (const key of [`factory:${id}`, `commission:${id}`, `expense:${id}`, "payroll:2026-11", `profit-split:2026-11:${id}`]) assert.equal(isOutflowKey(key), true, key);
  for (const key of [`payment:${id}`, "payroll:2026-13", `profit-split:2026-11`, `factory:${id}:x`]) assert.equal(isOutflowKey(key), false, key);
});

test("the latest count becomes the new base; earlier flows tagged later do not move it", () => {
  const opening = entry({ entry_type: "opening", to_account_id: "cash", amount_lak: 1000, occurred_at: "2026-12-01T00:00:00+07:00" });
  const flows = [
    flow("cash", 500, "2026-12-02T10:00:00+07:00", "in"),
    // Tagged after the count, but dated before it: already in the counted cash.
    flow("cash", 200, "2026-12-03T09:00:00+07:00", "in"),
    flow("cash", 100, "2026-12-04T10:00:00+07:00", "out"),
  ];
  const count = { account_id: "cash", counted_lak: 1700, counted_at: "2026-12-03T18:00:00+07:00", cancelled_at: null };
  const [cash] = computeAccountBalances(["cash"], [opening], flows, [count]);
  assert.equal(cash.base_kind, "count");
  assert.equal(cash.base, 1700);
  assert.equal(cash.inflow, 0);
  assert.equal(cash.balance, 1600);

  // A cancelled count falls back to the opening balance.
  const [back] = computeAccountBalances(["cash"], [opening], flows, [{ ...count, cancelled_at: "2026-12-05T00:00:00Z" }]);
  assert.equal(back.base_kind, "opening");
  assert.equal(back.balance, 1000 + 500 + 200 - 100);

  // An opening balance set after a count wins over the older count.
  const later = entry({ entry_type: "opening", to_account_id: "cash", amount_lak: 50, occurred_at: "2026-12-04T00:00:00+07:00" });
  const [reset] = computeAccountBalances(["cash"], [later], flows, [count]);
  assert.equal(reset.base_kind, "opening");
  assert.equal(reset.balance, 50 - 100);
});

test("reads a banknote count and rejects unknown notes", () => {
  assert.deepEqual(readDenominations({ 100000: 3, 50000: "1", 500: 0 }), { counts: { 100000: 3, 50000: 1 }, total: 350000 });
  assert.deepEqual(readDenominations(undefined), { counts: {}, total: 0 });
  assert.equal(readDenominations({ 25000: 1 }), null);
  assert.equal(readDenominations({ 1000: -1 }), null);
  assert.equal(readDenominations({ 1000: 1.5 }), null);
  assert.equal(readDenominations([1]), null);
});

test("adds receipts up per order and method, skipping rows without an order", () => {
  assert.deepEqual(sumReceiptsByOrder([
    { order_id: "a", method: "cash", amount: 100 },
    { order_id: "a", method: "transfer", amount: "250" },
    { order_id: "a", method: "cash", amount: 50 },
    { order_id: "b", method: "other", amount: 70 },
    { order_id: null, method: "cash", amount: 999 },
  ]), {
    a: { cash: 150, transfer: 250, unknown: 0 },
    b: { cash: 0, transfer: 0, unknown: 70 },
  });
});
