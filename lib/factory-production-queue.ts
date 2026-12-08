export type FactoryProductionQueueVisibleStatus = "queued" | "in_production" | "awaiting_factory" | "sent_to_factory";
export type FactoryProductionQueueStatus = FactoryProductionQueueVisibleStatus | "pattern_laid" | "all_sizes_laid" | "ready_for_print";

export type FactoryProductionQueueActorFields = {
  assigned_by_user_id: string | null;
  pattern_laid_by_user_id: string | null;
  all_sizes_laid_by_user_id: string | null;
  ready_for_print_by_user_id: string | null;
  sent_to_factory_by_user_id: string | null;
  last_status_updated_by_user_id: string | null;
};
export type FactoryProductionQueueStatusTimestamps = {
  pattern_laid_at: string | null; all_sizes_laid_at: string | null;
  ready_for_print_at: string | null; sent_to_factory_at: string | null;
};
export const FACTORY_PRODUCTION_QUEUE_VISIBLE_STATUS_ORDER: FactoryProductionQueueVisibleStatus[] = [
  "queued", "in_production", "awaiting_factory", "sent_to_factory",
];
export const FACTORY_PRODUCTION_QUEUE_STATUS_ORDER = FACTORY_PRODUCTION_QUEUE_VISIBLE_STATUS_ORDER;
export const FACTORY_PRODUCTION_QUEUE_VISIBLE_STATUS_LABELS: Record<FactoryProductionQueueVisibleStatus, string> = {
  queued: "ລໍຖ້າວາງ", in_production: "ກຳລັງວາງຜະລິດ", awaiting_factory: "ລໍຖ້າສົ່ງໂຮງງານ", sent_to_factory: "ສົ່ງໂຮງງານແລ້ວ",
};
export const FACTORY_PRODUCTION_QUEUE_STATUS_LABELS = {
  ...FACTORY_PRODUCTION_QUEUE_VISIBLE_STATUS_LABELS,
  pattern_laid: "ກຳລັງວາງຜະລິດ", all_sizes_laid: "ກຳລັງວາງຜະລິດ", ready_for_print: "ກຳລັງວາງຜະລິດ",
};
export const FACTORY_PRODUCTION_QUEUE_STATUS_STYLES: Record<FactoryProductionQueueVisibleStatus, string> = {
  queued: "border border-amber-200 bg-amber-50 text-amber-700",
  in_production: "border border-sky-200 bg-sky-50 text-sky-700",
  awaiting_factory: "border border-violet-200 bg-violet-50 text-violet-700",
  sent_to_factory: "border border-emerald-200 bg-emerald-50 text-emerald-700",
};
export function normalizeFactoryProductionQueueStatus(status: FactoryProductionQueueStatus): FactoryProductionQueueVisibleStatus {
  return status === "pattern_laid" || status === "all_sizes_laid" || status === "ready_for_print" ? "in_production" : status;
}
export function getFactoryProductionQueueStatusIndex(status: FactoryProductionQueueStatus) {
  return FACTORY_PRODUCTION_QUEUE_VISIBLE_STATUS_ORDER.indexOf(normalizeFactoryProductionQueueStatus(status));
}
export function isFactoryProductionQueueCompleted(status: FactoryProductionQueueStatus) { return status === "sent_to_factory"; }
export function getFactoryProductionQueueNextStatus(status: FactoryProductionQueueStatus) {
  return FACTORY_PRODUCTION_QUEUE_VISIBLE_STATUS_ORDER[getFactoryProductionQueueStatusIndex(status) + 1] ?? null;
}
export function getFactoryProductionQueuePreviousStatus(status: FactoryProductionQueueStatus) {
  return FACTORY_PRODUCTION_QUEUE_VISIBLE_STATUS_ORDER[getFactoryProductionQueueStatusIndex(status) - 1] ?? null;
}
export function getFactoryProductionQueueListHref(status: FactoryProductionQueueVisibleStatus) {
  return status === "queued" ? "/factory-production-queue" : `/factory-production-queue/${status === "in_production" ? "in-production" : status === "awaiting_factory" ? "awaiting-factory" : "sent-to-factory"}`;
}

export type ProductionQueueUser = { id: string; full_name: string; role: string; is_active: boolean };
export type ProductionQueueDeposit = {
  id: string; status: string; production_queue_legacy: boolean; production_queue_entered_at: string | null;
  deposit_no: string; order_code: string | null; customer_name: string; team_name: string | null;
  production_priority: "normal" | "urgent" | null; production_sent_date: string | null; delivery_date: string | null;
  customer_phone?: string; fabric_name?: string; graphic_user_id?: string | null; admin_user_id?: string | null;
  factory_bill_code?: string | null; notes?: string | null; warning_note?: string | null;
};
export type ProductionQueueRow = {
  id: string; queue_date: string; queue_year: number; queue_month: number; queue_sequence: number;
  queue_number: string; order_no: string; planner_user_id: string | null; workload_piece_qty: number;
  pattern_user_id?: string | null; print_user_id?: string | null; dispatch_user_id?: string | null;
  pattern_completed_at?: string | null; pattern_completed_by_user_id?: string | null;
  print_started_at?: string | null; print_started_by_user_id?: string | null;
  status: FactoryProductionQueueStatus; planner_reassigned_at: string | null; planner_reassigned_by_user_id?: string | null;
  production_started_at: string | null; production_completed_at: string | null; sent_to_factory_at: string | null;
  production_started_by_user_id?: string | null; production_completed_by_user_id?: string | null;
  sent_to_factory_by_user_id?: string | null; last_status_updated_by_user_id?: string | null;
  assigned_by_user_id?: string | null; notes?: string; updated_at: string;
  on_hold_at?: string | null; on_hold_reason?: string | null; on_hold_by_user_id?: string | null;
  deposit: ProductionQueueDeposit | ProductionQueueDeposit[] | null;
};
export function getProductionQueueDeposit(row: ProductionQueueRow) { return Array.isArray(row.deposit) ? row.deposit[0] ?? null : row.deposit; }
// Only deposits enrolled after queue activation and still live belong in worker queues.
export function isCurrentProductionQueueRow(row: ProductionQueueRow) {
  const deposit = getProductionQueueDeposit(row);
  return Boolean(deposit && !deposit.production_queue_legacy && deposit.production_queue_entered_at && ["submitted", "approved", "converted"].includes(deposit.status));
}
export function getProductionOrderLabel(row: ProductionQueueRow) {
  const deposit = getProductionQueueDeposit(row);
  return deposit?.order_code?.trim() || deposit?.deposit_no || row.order_no;
}

// Today's business date in Laos (UTC+7) as YYYY-MM-DD.
export function getProductionBusinessDate(now: Date = new Date()) {
  return new Date(now.getTime() + 7 * 60 * 60 * 1000).toISOString().slice(0, 10);
}
// The production send date on the deposit; the queue date copied at enqueue is the fallback.
export function getProductionDueDate(row: Pick<ProductionQueueRow, "queue_date" | "deposit">) {
  const deposit = Array.isArray(row.deposit) ? row.deposit[0] ?? null : row.deposit;
  return deposit?.production_sent_date || row.queue_date || null;
}
// Whole days the job is past its send date; 0 = due today, negative = days left.
export function getProductionDaysOverdue(row: Pick<ProductionQueueRow, "queue_date" | "deposit">, today = getProductionBusinessDate()) {
  const due = getProductionDueDate(row);
  if (!due) return null;
  const difference = Date.parse(`${today}T00:00:00Z`) - Date.parse(`${due.slice(0, 10)}T00:00:00Z`);
  return Number.isFinite(difference) ? Math.round(difference / 86_400_000) : null;
}
// 0 = past its send date, 1 = urgent, 2 = normal. Mirrors factory_production_queue_priority_group in SQL.
export function getProductionPriorityGroup(row: ProductionQueueRow, today = getProductionBusinessDate()) {
  if ((getProductionDaysOverdue(row, today) ?? 0) > 0) return 0;
  return getProductionQueueDeposit(row)?.production_priority === "urgent" ? 1 : 2;
}
export function isProductionOnHold(row: Pick<ProductionQueueRow, "on_hold_at">) { return Boolean(row.on_hold_at); }

// Each worker's queue: overdue, then urgent, then earliest send date, then queue number. Held jobs go last.
// The server enforces the same order when a job starts (assert_production_task_startable).
export function compareProductionQueuePriority(a: ProductionQueueRow, b: ProductionQueueRow, today = getProductionBusinessDate()) {
  return Number(isProductionOnHold(a)) - Number(isProductionOnHold(b))
    || getProductionPriorityGroup(a, today) - getProductionPriorityGroup(b, today)
    || (getProductionDueDate(a) || "9999-12-31").localeCompare(getProductionDueDate(b) || "9999-12-31")
    || a.queue_sequence - b.queue_sequence;
}

export type ProductionStageAssignments = { patternUserId: string | null; printUserId: string | null; dispatchUserId: string | null };
export function getProductionStageAssignments(row: Pick<ProductionQueueRow, "planner_user_id" | "pattern_user_id" | "print_user_id" | "dispatch_user_id">): ProductionStageAssignments {
  return {
    patternUserId: row.pattern_user_id === undefined ? row.planner_user_id : row.pattern_user_id,
    printUserId: row.print_user_id === undefined ? row.planner_user_id : row.print_user_id,
    dispatchUserId: row.dispatch_user_id === undefined ? row.planner_user_id : row.dispatch_user_id,
  };
}
export function getProductionParticipants(row: ProductionQueueRow) {
  return [...new Set(Object.values(getProductionStageAssignments(row)).filter((id): id is string => Boolean(id)))];
}
// Dispatch retains order access, but production credit belongs to the two layout roles.
export function getProductionCreditParticipants(row: ProductionQueueRow) {
  const assigned = getProductionStageAssignments(row);
  return [...new Set([assigned.patternUserId, assigned.printUserId].filter((id): id is string => Boolean(id)))];
}
export function getProductionCredit(row: ProductionQueueRow, userId: string) {
  const participants = getProductionCreditParticipants(row);
  return participants.includes(userId) ? Number(row.workload_piece_qty) / participants.length : 0;
}
export function getProductionTaskWorker(row: ProductionQueueRow) {
  const assigned = getProductionStageAssignments(row);
  const status = normalizeFactoryProductionQueueStatus(row.status);
  return status === "queued" ? assigned.patternUserId : status === "in_production"
    ? row.pattern_completed_at ? assigned.printUserId : assigned.patternUserId : status === "awaiting_factory" ? assigned.dispatchUserId : null;
}
export function getProductionActiveWorker(row: ProductionQueueRow) {
  if (isProductionOnHold(row)) return null;
  return normalizeFactoryProductionQueueStatus(row.status) === "in_production" && (!row.pattern_completed_at || row.print_started_at) ? getProductionTaskWorker(row) : null;
}
export function getProductionReadyWorker(row: ProductionQueueRow) {
  if (isProductionOnHold(row)) return null;
  return row.status === "queued" || (row.status === "in_production" && row.pattern_completed_at && !row.print_started_at) ? getProductionTaskWorker(row) : null;
}
export function isProductionOrderCompleted(row: ProductionQueueRow) { return ["awaiting_factory", "sent_to_factory"].includes(row.status); }
export function formatProductionCredit(value: number) { return value.toLocaleString("en-US", { maximumFractionDigits: 2 }); }

// Production reports use the business date in Laos (UTC+7), independently of queue dates.
export function getProductionCompletionPeriod(value: string | null | undefined) {
  if (!value) return null;
  const timestamp = Date.parse(value);
  if (!Number.isFinite(timestamp)) return null;
  const localDate = new Date(timestamp + 7 * 60 * 60 * 1000);
  return { year: localDate.getUTCFullYear(), month: localDate.getUTCMonth() + 1 };
}
export function getProductionCompletionDateRange(year: number, month?: number) {
  const offset = 7 * 60 * 60 * 1000;
  const startMonth = month === undefined ? 0 : month - 1;
  const endMonth = month === undefined ? 12 : month;
  return { start: new Date(Date.UTC(year, startMonth, 1) - offset).toISOString(), end: new Date(Date.UTC(year, endMonth, 1) - offset).toISOString() };
}

// One worker's view of the queue, for the "my work" page.
// active: the task they are doing now (at most one); ready: tasks they may start, in queue order;
// dispatch: orders awaiting their factory review; held: their paused tasks.
export function buildProductionWorkload(rows: ProductionQueueRow[], workerId: string, today = getProductionBusinessDate()) {
  const current = rows.filter(isCurrentProductionQueueRow);
  const byPriority = (a: ProductionQueueRow, b: ProductionQueueRow) => compareProductionQueuePriority(a, b, today);
  const active = current.find(row => getProductionActiveWorker(row) === workerId) ?? null;
  const ready = current.filter(row => getProductionReadyWorker(row) === workerId).sort(byPriority);
  const dispatch = current.filter(row => !isProductionOnHold(row) && row.status === "awaiting_factory" && getProductionTaskWorker(row) === workerId).sort(byPriority);
  const held = current.filter(row => isProductionOnHold(row) && getProductionTaskWorker(row) === workerId).sort(byPriority);
  const pending = [...(active ? [active] : []), ...ready, ...dispatch, ...held];
  return {
    active, ready, dispatch, held,
    pendingCount: pending.length,
    pendingPieces: pending.reduce((sum, row) => sum + Number(row.workload_piece_qty || 0), 0),
    overdueCount: pending.filter(row => !isProductionOnHold(row) && (getProductionDaysOverdue(row, today) ?? 0) > 0).length,
    doneToday: current.filter(row => row.production_completed_at && getProductionBusinessDate(new Date(row.production_completed_at)) === today
      && getProductionCreditParticipants(row).includes(workerId)).length,
  };
}

export const PRODUCTION_STEP_LABELS = ["ວາງ Pattern", "ວາງພ້ອມພິມ", "ກວດກ່ອນສົ່ງ", "ສົ່ງໂຮງງານ"] as const;
// Index of the order's current step in PRODUCTION_STEP_LABELS (4 = all done) and whether it has started.
export function getProductionStep(row: ProductionQueueRow): { index: number; started: boolean } {
  const status = normalizeFactoryProductionQueueStatus(row.status);
  if (status === "queued") return { index: 0, started: false };
  if (status === "in_production") return row.pattern_completed_at ? { index: 1, started: Boolean(row.print_started_at) } : { index: 0, started: true };
  if (status === "awaiting_factory") return { index: 2, started: true };
  return { index: 4, started: true };
}

export type ProductionBoardColumnKey = "unassigned" | "queued" | "pattern" | "print" | "awaiting_factory" | "on_hold";
export const PRODUCTION_BOARD_COLUMNS: { key: ProductionBoardColumnKey; label: string }[] = [
  { key: "unassigned", label: "ລໍຖ້າມອບໝາຍ" }, { key: "queued", label: "ລໍຖ້າວາງ" }, { key: "pattern", label: "ວາງ Pattern" },
  { key: "print", label: "ວາງພ້ອມພິມ" }, { key: "awaiting_factory", label: "ລໍຖ້າສົ່ງໂຮງງານ" }, { key: "on_hold", label: "ພັກງານ" },
];
// Board column of a live job; null once it has been sent to the factory.
export function getProductionBoardColumn(row: ProductionQueueRow): ProductionBoardColumnKey | null {
  const status = normalizeFactoryProductionQueueStatus(row.status);
  if (status === "sent_to_factory") return null;
  if (isProductionOnHold(row)) return "on_hold";
  if (!getProductionTaskWorker(row)) return "unassigned";
  if (status === "queued") return "queued";
  if (status === "in_production") return row.pattern_completed_at ? "print" : "pattern";
  return "awaiting_factory";
}

const HOUR = 3_600_000;
// Average working time per step over jobs that finished that step in the last `days` days.
export const PRODUCTION_STAGE_TIMINGS = [
  { key: "pattern", label: "ວາງ Pattern", start: "production_started_at", end: "pattern_completed_at" },
  { key: "print_wait", label: "ລໍຖ້າເລີ່ມພ້ອມພິມ", start: "pattern_completed_at", end: "print_started_at" },
  { key: "print", label: "ວາງພ້ອມພິມ", start: "print_started_at", end: "production_completed_at" },
  { key: "dispatch", label: "ກວດ ແລະ ສົ່ງໂຮງງານ", start: "production_completed_at", end: "sent_to_factory_at" },
] as const;
export function getProductionStageAverages(rows: ProductionQueueRow[], now = new Date(), days = 30) {
  const since = now.getTime() - days * 24 * HOUR;
  return PRODUCTION_STAGE_TIMINGS.map(stage => {
    const durations = rows.flatMap(row => {
      const start = Date.parse(row[stage.start] || ""), end = Date.parse(row[stage.end] || "");
      return Number.isFinite(start) && Number.isFinite(end) && end >= start && end >= since ? [end - start] : [];
    });
    return { key: stage.key, label: stage.label, count: durations.length,
      averageHours: durations.length ? durations.reduce((sum, value) => sum + value, 0) / durations.length / HOUR : null };
  });
}
export function formatProductionDuration(hours: number | null) {
  if (hours === null) return "-";
  const minutes = Math.round(hours * 60);
  if (minutes < 60) return `${minutes}ນທ`;
  if (minutes < 24 * 60) return `${Math.floor(minutes / 60)}ຊມ ${minutes % 60}ນທ`;
  return `${Math.floor(minutes / 1440)}ມື້ ${Math.round((minutes % 1440) / 60)}ຊມ`;
}

export function buildProductionBoard(rows: ProductionQueueRow[], today = getProductionBusinessDate(), now = new Date()) {
  const current = rows.filter(isCurrentProductionQueueRow);
  const columns = Object.fromEntries(PRODUCTION_BOARD_COLUMNS.map(column => [column.key, [] as ProductionQueueRow[]])) as Record<ProductionBoardColumnKey, ProductionQueueRow[]>;
  for (const row of current) {
    const column = getProductionBoardColumn(row);
    if (column) columns[column].push(row);
  }
  for (const list of Object.values(columns)) list.sort((a, b) => compareProductionQueuePriority(a, b, today));
  const live = current.filter(row => getProductionBoardColumn(row) !== null);
  const sentToday = current.filter(row => row.status === "sent_to_factory" && row.sent_to_factory_at && getProductionBusinessDate(new Date(row.sent_to_factory_at)) === today);
  const averages = getProductionStageAverages(current, now);
  const slowest = averages.filter(stage => (stage.averageHours ?? 0) > 0).sort((a, b) => b.averageHours! - a.averageHours!)[0] ?? null;
  return {
    columns, averages, slowest,
    liveCount: live.length,
    livePieces: live.reduce((sum, row) => sum + Number(row.workload_piece_qty || 0), 0),
    overdueCount: live.filter(row => !isProductionOnHold(row) && (getProductionDaysOverdue(row, today) ?? 0) > 0).length,
    heldCount: columns.on_hold.length,
    sentTodayCount: sentToday.length,
    sentTodayPieces: sentToday.reduce((sum, row) => sum + Number(row.workload_piece_qty || 0), 0),
  };
}
