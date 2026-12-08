"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { RefreshCw } from "lucide-react";
import {
  PRODUCTION_BOARD_COLUMNS, buildProductionBoard, buildProductionWorkload, formatProductionDuration, getProductionBusinessDate,
  getProductionDaysOverdue, getProductionDueDate, getProductionOrderLabel, getProductionParticipants, getProductionQueueDeposit,
  getProductionStageAssignments, getProductionStep, getProductionTaskWorker,
  type ProductionBoardColumnKey, type ProductionQueueRow, type ProductionQueueUser,
} from "@/lib/factory-production-queue";
import { parseOrderCode } from "@/lib/order-code";
import { isProductionRole } from "@/lib/role-groups";
import { PlannerAssignmentButton } from "./planner-assignment-button";
import { ProductionQueueNav } from "./production-queue-nav";
import { DueBadge, OrderTypeBadge } from "./queue-badges";
import { callProductionQueueApi, formatProductionDate } from "./queue-client";
import { StepIcon, type StepState } from "./step-icon";
import { useProductionRefresh } from "./use-production-refresh";

type Payload = { rows: ProductionQueueRow[]; users: ProductionQueueUser[]; profile: { id: string; role: string } };
const COLUMN_STYLES: Record<ProductionBoardColumnKey, string> = {
  unassigned: "border-slate-200 bg-slate-50", queued: "border-amber-200 bg-amber-50/70", pattern: "border-sky-200 bg-sky-50/70",
  print: "border-indigo-200 bg-indigo-50/70", awaiting_factory: "border-violet-200 bg-violet-50/70", on_hold: "border-orange-200 bg-orange-50/70",
};

export function ProductionBoardContent() {
  const requestVersion = useRef(0);
  const [payload, setPayload] = useState<Payload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");
  const [typeFilter, setTypeFilter] = useState("ALL");
  const [workerFilter, setWorkerFilter] = useState("ALL");

  const load = useCallback(async (background = false) => {
    const version = ++requestVersion.current;
    if (!background) setLoading(true);
    setError("");
    try {
      const result = await callProductionQueueApi<Payload>("/api/factory-production/queue");
      if (version === requestVersion.current) setPayload(result);
    } catch (err) {
      if (version === requestVersion.current) { setError(err instanceof Error ? err.message : "ໂຫຼດຄິວບໍ່ສຳເລັດ"); setPayload(null); }
    } finally { if (version === requestVersion.current) setLoading(false); }
  }, []);
  useEffect(() => { void load(); }, [load]);
  const refresh = useCallback(() => load(true), [load]);
  useProductionRefresh(refresh);

  const today = getProductionBusinessDate();
  const rows = useMemo(() => payload?.rows || [], [payload?.rows]);
  const users = useMemo(() => payload?.users || [], [payload?.users]);
  const names = useMemo(() => new Map(users.map(user => [user.id, user.full_name])), [users]);
  const people = useMemo(() => users.filter(user => user.is_active && isProductionRole(user.role)), [users]);
  // Totals always cover the whole queue; filters narrow only the columns.
  const board = useMemo(() => buildProductionBoard(rows, today), [rows, today]);
  const filteredBoard = useMemo(() => {
    const term = search.trim().toLowerCase();
    return buildProductionBoard(rows.filter(row => {
      const d = getProductionQueueDeposit(row);
      if (!d) return false;
      const { orderType } = parseOrderCode(d.order_code || "");
      if (typeFilter === "PK" && !/^(PK|MK)/.test(orderType)) return false;
      if (typeFilter === "PM" && !/^(PM|MM)/.test(orderType)) return false;
      if (workerFilter !== "ALL" && !getProductionParticipants(row).includes(workerFilter)) return false;
      return !term || [row.queue_number, row.order_no, d.order_code, d.deposit_no, d.customer_name, d.team_name].join(" ").toLowerCase().includes(term);
    }), today);
  }, [rows, search, typeFilter, workerFilter, today]);
  const loads = useMemo(() => {
    const list = people.map(user => ({ user, work: buildProductionWorkload(rows, user.id, today) }))
      .filter(({ user, work }) => user.role !== "superadmin" || work.pendingCount > 0);
    const most = Math.max(1, ...list.map(({ work }) => work.pendingPieces));
    return list.map(item => ({ ...item, share: item.work.pendingPieces / most }));
  }, [people, rows, today]);

  if (payload && payload.profile.role !== "superadmin") return <div className="space-y-5">
    <ProductionQueueNav active="board" isSuperadmin />
    <p role="alert" className="rounded-2xl border border-slate-200 bg-white p-6 text-sm font-bold text-slate-600">ໜ້ານີ້ສຳລັບ superadmin ເທົ່ານັ້ນ.</p>
  </div>;

  return <div className="space-y-5">
    <header className="flex flex-wrap items-end justify-between gap-3">
      <div>
        <h1 className="text-3xl font-extrabold text-slate-900">ພາບລວມຄິວ</h1>
        <p className="mt-2 text-sm text-slate-500">ທຸກງານທີ່ຍັງບໍ່ສົ່ງໂຮງງານ ແບ່ງຕາມຂັ້ນຕອນ. ໃນແຕ່ລະຖັນ ລຽງຕາມລຳດັບຄິວ.</p>
      </div>
      <button type="button" onClick={() => void load()} disabled={loading} className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 text-sm font-black disabled:opacity-50">
        <RefreshCw size={16} className={loading ? "animate-spin" : ""} />ໂຫຼດຄືນ
      </button>
    </header>
    <ProductionQueueNav active="board" isSuperadmin />
    {error && <p role="alert" className="rounded-2xl border border-rose-200 bg-rose-50 p-4 text-sm font-bold text-rose-700">{error}</p>}

    <section aria-label="ຕົວເລກສຳຄັນ" className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
      <Stat label="ງານຄ້າງທັງໝົດ" value={`${board.liveCount}`} note={`${board.livePieces.toLocaleString()} ຜືນ`} />
      <Stat label="ເລີຍວັນສົ່ງຜະລິດ" value={`${board.overdueCount}`} note="ຍັງບໍ່ພັກ ແລະ ຍັງບໍ່ສົ່ງ" tone={board.overdueCount ? "rose" : undefined} />
      <Stat label="ພັກງານ" value={`${board.heldCount}`} note="ລໍຖ້າຂໍ້ມູນ" tone={board.heldCount ? "amber" : undefined} />
      <Stat label="ສົ່ງໂຮງງານມື້ນີ້" value={`${board.sentTodayCount}`} note={`${board.sentTodayPieces.toLocaleString()} ຜືນ`} />
      <div className="rounded-2xl border border-slate-200 bg-white p-4">
        <div className="text-sm font-bold text-slate-500">ຂັ້ນທີ່ຊ້າສຸດ (30 ມື້)</div>
        <div className="mt-1 text-xl font-extrabold text-slate-900">{board.slowest?.label ?? "-"}</div>
        <ul className="mt-2 space-y-0.5 text-xs text-slate-600">
          {board.averages.map(stage => <li key={stage.key} className="flex justify-between gap-2"><span>{stage.label}</span><span className="font-bold tabular-nums">{formatProductionDuration(stage.averageHours)}</span></li>)}
        </ul>
      </div>
    </section>

    <section aria-label="ພາລະງານລາຍຄົນ" className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
      {loads.map(({ user, work, share }) => {
        const busy = Boolean(work.active);
        return <button key={user.id} type="button" aria-pressed={workerFilter === user.id} onClick={() => setWorkerFilter(current => current === user.id ? "ALL" : user.id)}
          className={`space-y-2 rounded-2xl border bg-white p-4 text-left transition hover:border-sky-300 ${workerFilter === user.id ? "border-sky-500 ring-2 ring-sky-200" : "border-slate-200"}`}>
          <span className="flex items-center justify-between gap-2">
            <span className="font-extrabold text-slate-900">{user.full_name}</span>
            <span className={`rounded-full px-2.5 py-0.5 text-xs font-black ${busy ? "bg-sky-100 text-sky-800" : "bg-emerald-100 text-emerald-800"}`}>{busy ? "ກຳລັງເຮັດ" : "ຫວ່າງ"}</span>
          </span>
          <span className="block truncate text-sm text-slate-600">{work.active ? `#${work.active.queue_number} ${getProductionOrderLabel(work.active)} · ${work.active.pattern_completed_at ? "ວາງພ້ອມພິມ" : "ວາງ Pattern"}` : "ບໍ່ມີງານກຳລັງເຮັດ"}</span>
          <span aria-hidden="true" className="block h-2 overflow-hidden rounded-full bg-slate-200"><span className={`block h-full rounded-full ${work.overdueCount ? "bg-rose-600" : "bg-sky-600"}`} style={{ width: `${Math.round(share * 100)}%` }} /></span>
          <span className="block text-xs font-bold text-slate-600">ຄ້າງ {work.pendingCount} ງານ · {work.pendingPieces.toLocaleString()} ຜືນ{work.overdueCount ? ` · ເລີຍກຳນົດ ${work.overdueCount}` : ""}</span>
        </button>;
      })}
    </section>

    <section aria-label="ຕົວກອງ" className="flex flex-wrap items-end gap-3 rounded-2xl border border-slate-100 bg-white p-4">
      <label className="min-w-0 flex-[1_1_240px] text-xs font-bold text-slate-500">ຄົ້ນຫາ
        <input type="search" value={search} onChange={event => setSearch(event.target.value)} placeholder="ເລກຄິວ / ອໍເດີ້ / ລູກຄ້າ"
          className="mt-1 block min-h-11 w-full rounded-xl border border-slate-200 px-3 text-sm font-bold text-slate-900 outline-none focus:border-sky-400" />
      </label>
      <label className="text-xs font-bold text-slate-500">ປະເພດ
        <select value={typeFilter} onChange={event => setTypeFilter(event.target.value)} className="mt-1 block min-h-11 rounded-xl border border-slate-200 bg-white px-3 text-sm font-bold text-slate-900">
          <option value="ALL">ທັງໝົດ</option><option value="PK">PK / MK</option><option value="PM">PM / MM</option>
        </select>
      </label>
      <label className="text-xs font-bold text-slate-500">ຜູ້ຮັບຜິດຊອບ
        <select value={workerFilter} onChange={event => setWorkerFilter(event.target.value)} className="mt-1 block min-h-11 rounded-xl border border-slate-200 bg-white px-3 text-sm font-bold text-slate-900">
          <option value="ALL">ທຸກຄົນ</option>{people.map(user => <option key={user.id} value={user.id}>{user.full_name}</option>)}
        </select>
      </label>
    </section>

    <section aria-label="ບອດຄິວ" className="overflow-x-auto pb-2">
      {loading && !payload ? <p role="status" className="rounded-2xl bg-white p-10 text-center font-bold text-slate-500">ກຳລັງໂຫຼດ...</p>
        : <div className="grid min-w-[1080px] grid-cols-6 items-start gap-3">
          {PRODUCTION_BOARD_COLUMNS.map(column => {
            const list = filteredBoard.columns[column.key];
            return <div key={column.key} role="group" aria-label={column.label} className={`rounded-2xl border p-2.5 ${COLUMN_STYLES[column.key]}`}>
              <div className="flex items-center justify-between px-1 pb-2">
                <h2 className="text-sm font-black text-slate-900">{column.label}</h2>
                <span className="rounded-full bg-white px-2 py-0.5 text-xs font-black text-slate-700">{list.length}</span>
              </div>
              <div className="space-y-2">
                {!list.length && <p className="rounded-xl border border-dashed border-slate-300 px-3 py-4 text-center text-xs font-bold text-slate-500">ບໍ່ມີງານ</p>}
                {list.map(row => <BoardCard key={row.id} row={row} column={column.key} today={today} names={names} users={users} onSaved={() => load(true)} />)}
              </div>
            </div>;
          })}
        </div>}
    </section>
  </div>;
}

function Stat({ label, value, note, tone }: { label: string; value: string; note: string; tone?: "rose" | "amber" }) {
  const box = tone === "rose" ? "border-rose-200 bg-rose-50" : tone === "amber" ? "border-amber-200 bg-amber-50" : "border-slate-200 bg-white";
  const text = tone === "rose" ? "text-rose-800" : tone === "amber" ? "text-amber-900" : "text-slate-900";
  return <div className={`rounded-2xl border p-4 ${box}`}>
    <div className={`text-sm font-bold ${tone ? text : "text-slate-500"}`}>{label}</div>
    <div className={`mt-1 text-2xl font-extrabold ${text}`}>{value}</div>
    <div className={`text-sm ${tone ? text : "text-slate-500"}`}>{note}</div>
  </div>;
}

function BoardCard({ row, column, today, names, users, onSaved }: {
  row: ProductionQueueRow; column: ProductionBoardColumnKey; today: string; names: Map<string, string>; users: ProductionQueueUser[]; onSaved: () => Promise<void>;
}) {
  const d = getProductionQueueDeposit(row)!;
  const days = getProductionDaysOverdue(row, today);
  const overdue = column !== "on_hold" && days !== null && days > 0;
  const worker = getProductionTaskWorker(row);
  const waitingPrint = column === "print" && !row.print_started_at;
  const step = getProductionStep(row);
  // Moving icons only where work is happening (now) or can start (next); the rest stay still.
  const iconState: StepState = column === "on_hold" ? "held" : column === "unassigned" ? "todo"
    : step.started ? (column === "awaiting_factory" ? "next" : "now") : column === "queued" ? "todo" : "next";
  return <article className={`space-y-1.5 rounded-xl border bg-white p-2.5 text-sm ${overdue ? "border-rose-300 shadow-[inset_3px_0_0_#e11d48]" : "border-slate-200"}`}>
    <div className="flex items-center justify-between gap-1.5">
      <span className="flex items-center gap-1.5">
        <StepIcon index={step.index} state={iconState} size="sm" decorative={false} />
        <span className="text-xs font-black text-slate-500">#{row.queue_number}</span>
      </span>
      <OrderTypeBadge orderCode={d.order_code} />
    </div>
    <Link prefetch={false} href={`/factory-production-queue/records/${row.id}`} className="block truncate font-black text-slate-900 hover:text-sky-700 hover:underline">{getProductionOrderLabel(row)}</Link>
    <div className="truncate text-xs text-slate-500">{d.team_name || d.customer_name}</div>
    <div className="flex flex-wrap items-center gap-1.5 text-xs font-bold text-slate-600">
      <span>ສົ່ງຜະລິດ {formatProductionDate(getProductionDueDate(row))}</span>
      {d.production_priority === "urgent" && <span className="text-rose-700">ງານດ່ວນ</span>}
      {column !== "on_hold" && <DueBadge daysOverdue={days} />}
      {waitingPrint && <span className="text-indigo-700">ລໍຖ້າເລີ່ມ</span>}
    </div>
    {column === "on_hold" && <div className="rounded-lg bg-orange-50 px-2 py-1 text-xs font-bold text-orange-900">{row.on_hold_reason}</div>}
    <div className="flex items-center justify-between gap-2 border-t border-slate-100 pt-1.5 text-xs font-bold text-slate-700">
      <span className="min-w-0 truncate">{worker ? names.get(worker) || "-" : "ຍັງບໍ່ມອບ"}</span>
      <span className="tabular-nums">{Number(row.workload_piece_qty).toLocaleString()} ຜືນ</span>
    </div>
    {column === "unassigned" && <PlannerAssignmentButton compact queueId={row.id} orderLabel={getProductionOrderLabel(row)} plannerUserId={row.planner_user_id}
      assignments={getProductionStageAssignments(row)} pieceQty={Number(row.workload_piece_qty)} users={users} onSaved={onSaved} />}
  </article>;
}

