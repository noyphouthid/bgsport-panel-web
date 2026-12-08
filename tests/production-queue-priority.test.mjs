import assert from "node:assert/strict";
import test from "node:test";
import {
  compareProductionQueuePriority, getProductionBusinessDate, getProductionDaysOverdue, getProductionPriorityGroup,
  getProductionReadyWorker, getProductionActiveWorker,
} from "../lib/factory-production-queue.ts";

const TODAY = "2026-12-09";
const row = (queue_sequence, { sent = null, urgent = false, hold = false, status = "queued" } = {}) => ({
  id: `q${queue_sequence}`, queue_sequence, queue_date: "2026-12-01", status, pattern_user_id: "u1", print_user_id: "u1", dispatch_user_id: "u1",
  planner_user_id: "u1", on_hold_at: hold ? "2026-12-08T03:00:00Z" : null,
  deposit: { production_priority: urgent ? "urgent" : "normal", production_sent_date: sent },
});
const order = rows => [...rows].sort((a, b) => compareProductionQueuePriority(a, b, TODAY)).map(r => r.id);

test("business date follows Laos time", () => {
  assert.equal(getProductionBusinessDate(new Date("2026-12-08T17:30:00Z")), "2026-12-09");
  assert.equal(getProductionBusinessDate(new Date("2026-12-08T16:59:00Z")), "2026-12-08");
});

test("days overdue counts from the deposit's send date, falling back to the queue date", () => {
  assert.equal(getProductionDaysOverdue(row(1, { sent: "2026-12-07" }), TODAY), 2);
  assert.equal(getProductionDaysOverdue(row(1, { sent: "2026-12-09" }), TODAY), 0);
  assert.equal(getProductionDaysOverdue(row(1, { sent: "2026-12-12" }), TODAY), -3);
  assert.equal(getProductionDaysOverdue(row(1), TODAY), 8);
});

test("priority groups: overdue, then urgent, then normal; due today is not overdue", () => {
  assert.equal(getProductionPriorityGroup(row(1, { sent: "2026-12-08" }), TODAY), 0);
  assert.equal(getProductionPriorityGroup(row(1, { sent: "2026-12-09", urgent: true }), TODAY), 1);
  assert.equal(getProductionPriorityGroup(row(1, { sent: "2026-12-09" }), TODAY), 2);
});

test("queue order: overdue, urgent, earliest send date, queue number, held last", () => {
  assert.deepEqual(order([
    row(1, { sent: "2026-12-20" }),
    row(2, { sent: "2026-12-12", urgent: true }),
    row(3, { sent: "2026-12-08" }),
    row(4, { sent: "2026-12-10" }),
    row(5, { sent: "2026-12-10" }),
    row(6, { sent: "2026-12-01", hold: true }),
  ]), ["q3", "q2", "q4", "q5", "q1", "q6"]);
});

test("held jobs are neither ready nor active, so they never block the worker", () => {
  assert.equal(getProductionReadyWorker(row(1, { hold: true })), null);
  assert.equal(getProductionReadyWorker(row(1)), "u1");
  const active = { ...row(2, { status: "in_production" }), pattern_completed_at: null };
  assert.equal(getProductionActiveWorker(active), "u1");
  assert.equal(getProductionActiveWorker({ ...active, on_hold_at: "2026-12-08T03:00:00Z" }), null);
});

test("workload splits one worker's queue into active, ready, dispatch and held", async () => {
  const { buildProductionWorkload, getProductionStep } = await import("../lib/factory-production-queue.ts");
  const live = { status: "submitted", production_queue_legacy: false, production_queue_entered_at: "2026-12-01T00:00:00Z" };
  const job = (n, extra = {}, sent = "2026-12-12") => ({ ...row(n, { sent }), workload_piece_qty: 10, ...extra, deposit: { ...row(n, { sent }).deposit, ...live } });
  const rows = [
    job(1, { status: "in_production", pattern_completed_at: null }),
    job(2, {}, "2026-12-20"), job(3, {}, "2026-12-05"),
    job(4, { status: "awaiting_factory", pattern_completed_at: "x", print_started_at: "x" }),
    job(5, { on_hold_at: "2026-12-08T00:00:00Z" }),
    job(6, { status: "queued", pattern_user_id: "u2", print_user_id: "u2", dispatch_user_id: "u2", planner_user_id: "u2" }),
    job(7, { status: "sent_to_factory", production_completed_at: "2026-12-09T02:00:00Z" }),
    { ...job(8), deposit: { ...job(8).deposit, production_queue_legacy: true } },
  ];
  const work = buildProductionWorkload(rows, "u1", TODAY);
  assert.equal(work.active.id, "q1");
  assert.deepEqual(work.ready.map(r => r.id), ["q3", "q2"]);
  assert.deepEqual(work.dispatch.map(r => r.id), ["q4"]);
  assert.deepEqual(work.held.map(r => r.id), ["q5"]);
  assert.equal(work.pendingCount, 5); assert.equal(work.pendingPieces, 50);
  assert.equal(work.overdueCount, 1);
  assert.equal(work.doneToday, 1);
  assert.deepEqual(getProductionStep(rows[0]), { index: 0, started: true });
  assert.deepEqual(getProductionStep({ ...rows[0], pattern_completed_at: "x" }), { index: 1, started: false });
  assert.deepEqual(getProductionStep(rows[3]), { index: 2, started: true });
  assert.deepEqual(getProductionStep(rows[6]), { index: 4, started: true });
});

test("board sorts live jobs into columns and measures stage times", async () => {
  const { buildProductionBoard, formatProductionDuration } = await import("../lib/factory-production-queue.ts");
  const live = { status: "submitted", production_queue_legacy: false, production_queue_entered_at: "2026-12-01T00:00:00Z" };
  const job = (n, extra = {}, sent = "2026-12-12") => ({ ...row(n, { sent }), workload_piece_qty: 10, ...extra, deposit: { ...row(n, { sent }).deposit, ...live } });
  const none = { pattern_user_id: null, print_user_id: null, dispatch_user_id: null, planner_user_id: null };
  const rows = [
    job(1, none), job(2, {}, "2026-12-01"), job(3, {}, "2026-12-20"),
    job(4, { status: "in_production" }),
    job(5, { status: "in_production", pattern_completed_at: "2026-12-08T02:00:00Z" }),
    job(6, { status: "awaiting_factory" }),
    job(7, { on_hold_at: "2026-12-08T00:00:00Z" }),
    job(8, { status: "sent_to_factory", production_started_at: "2026-12-08T01:00:00Z", pattern_completed_at: "2026-12-08T02:30:00Z",
      print_started_at: "2026-12-08T03:00:00Z", production_completed_at: "2026-12-08T04:00:00Z", sent_to_factory_at: "2026-12-09T01:00:00Z" }),
  ];
  const board = buildProductionBoard(rows, TODAY, new Date("2026-12-09T05:00:00Z"));
  const ids = key => board.columns[key].map(r => r.id);
  assert.deepEqual(ids("unassigned"), ["q1"]);
  assert.deepEqual(ids("queued"), ["q2", "q3"]);
  assert.deepEqual(ids("pattern"), ["q4"]);
  assert.deepEqual(ids("print"), ["q5"]);
  assert.deepEqual(ids("awaiting_factory"), ["q6"]);
  assert.deepEqual(ids("on_hold"), ["q7"]);
  assert.equal(board.liveCount, 7); assert.equal(board.livePieces, 70);
  assert.equal(board.overdueCount, 1); assert.equal(board.heldCount, 1);
  assert.equal(board.sentTodayCount, 1);
  assert.deepEqual(board.averages.map(a => a.averageHours), [1.5, 0.5, 1, 21]);
  assert.equal(board.slowest.key, "dispatch");
  assert.equal(formatProductionDuration(1.5), "1ຊມ 30ນທ");
  assert.equal(formatProductionDuration(0.25), "15ນທ");
  assert.equal(formatProductionDuration(30), "1ມື້ 6ຊມ");
});
