import assert from "node:assert/strict";
import test from "node:test";
import { payrollToday } from "../lib/payroll-history.ts";

test("today follows the Laos calendar date", () => {
  assert.equal(payrollToday(new Date("2026-11-30T18:00:00Z")), "2026-12-01");
});
