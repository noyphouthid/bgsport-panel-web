"use client";

import Link from "next/link";
import dynamic from "next/dynamic";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Check, ClipboardList, Pause, Play, RefreshCw, Send } from "lucide-react";
import toast from "react-hot-toast";
import {
  PRODUCTION_STEP_LABELS, buildProductionWorkload, getProductionBusinessDate, getProductionDaysOverdue, getProductionDueDate,
  getProductionOrderLabel, getProductionQueueDeposit, getProductionStep,
  type FactoryProductionQueueVisibleStatus, type ProductionQueueRow, type ProductionQueueUser,
} from "@/lib/factory-production-queue";
import { isProductionRole } from "@/lib/role-groups";
import { HoldDialog } from "./hold-dialog";
import { ProductionQueueNav } from "./production-queue-nav";
import { DueBadge, OrderTypeBadge, UrgentBadge } from "./queue-badges";
import { callProductionQueueApi, formatProductionDate } from "./queue-client";
import { StepIcon, type StepState } from "./step-icon";
import { useProductionRefresh } from "./use-production-refresh";

const FactoryReview = dynamic(() => import("./factory-review"), { ssr: false });
type Payload = { rows: ProductionQueueRow[]; users: ProductionQueueUser[]; profile: { id: string; role: string } };
type Action = { label: string; icon: typeof Play; run: () => void };

export function MyWorkPageContent() {
  const requestVersion = useRef(0);
  const [payload, setPayload] = useState<Payload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [selectedWorker, setSelectedWorker] = useState("");
  const [workingId, setWorkingId] = useState<string | null>(null);
  const [holdTarget, setHoldTarget] = useState<{ id: string; label: string } | null>(null);
  const [reviewId, setReviewId] = useState<string | null>(null);

  const load = useCallback(async (background = false) => {
    const version = ++requestVersion.current;
    if (!background) setLoading(true);
    setError("");
    try {
      const result = await callProductionQueueApi<Payload>("/api/factory-production/queue");
      if (version !== requestVersion.current) return;
      setPayload(result);
      if (result.profile.role === "superadmin") {
        try { setSelectedWorker(current => current || localStorage.getItem(`production-planner:${result.profile.id}:queue`) || ""); } catch {}
      }
    } catch (err) {
      if (version === requestVersion.current) { setError(err instanceof Error ? err.message : "ໂຫຼດຄິວບໍ່ສຳເລັດ"); setPayload(null); }
    } finally { if (version === requestVersion.current) setLoading(false); }
  }, []);
  useEffect(() => { void load(); }, [load]);
  const refresh = useCallback(() => load(true), [load]);
  useProductionRefresh(refresh);

  const isSuperadmin = payload?.profile.role === "superadmin";
  const people = useMemo(() => (payload?.users || []).filter(user => user.is_active && isProductionRole(user.role)), [payload?.users]);
  const names = useMemo(() => new Map((payload?.users || []).map(user => [user.id, user.full_name])), [payload?.users]);
  const workerId = !payload ? "" : !isSuperadmin ? payload.profile.id
    : people.some(user => user.id === selectedWorker) ? selectedWorker : (people.find(user => user.role !== "superadmin") || people[0])?.id || "";
  const today = getProductionBusinessDate();
  const work = useMemo(() => buildProductionWorkload(payload?.rows || [], workerId, today), [payload?.rows, workerId, today]);
  // The focus card shows the task in progress, otherwise the first task this worker may start.
  const focus = work.active ?? work.ready[0] ?? null;
  const upcoming = work.active ? work.ready : work.ready.slice(1);

  const mutate = async (id: string, body: Record<string, unknown>, success: string) => {
    setWorkingId(id);
    try {
      await callProductionQueueApi("/api/factory-production/queue", { method: "PATCH", body: JSON.stringify({ ...body, id }) });
      toast.success(success);
      setHoldTarget(null); setReviewId(null);
      await load(true);
    } catch (err) { toast.error(err instanceof Error ? err.message : "ບັນທຶກບໍ່ສຳເລັດ"); }
    finally { setWorkingId(null); }
  };
  const changeStatus = (id: string, targetStatus: FactoryProductionQueueVisibleStatus, success: string) =>
    mutate(id, { action: "update_status", targetStatus }, success);

  const focusAction = (row: ProductionQueueRow): Action | null => {
    const busy = Boolean(work.active) && row.id !== work.active?.id;
    if (busy) return null;
    if (row.status === "queued") return { label: "ເລີ່ມວາງ Pattern", icon: Play, run: () => void changeStatus(row.id, "in_production", "ເລີ່ມວາງ Pattern ແລ້ວ") };
    if (!row.pattern_completed_at) return { label: "ວາງ Pattern ສຳເລັດແລ້ວ", icon: Check, run: () => void mutate(row.id, { action: "complete_pattern" }, "ວາງ Pattern ສຳເລັດ") };
    if (!row.print_started_at) return { label: "ເລີ່ມວາງພ້ອມພິມ", icon: Play, run: () => void mutate(row.id, { action: "start_print" }, "ເລີ່ມວາງພ້ອມພິມແລ້ວ") };
    return { label: "ວາງພ້ອມພິມສຳເລັດແລ້ວ", icon: Check, run: () => void changeStatus(row.id, "awaiting_factory", "ວາງພ້ອມພິມສຳເລັດ") };
  };
  const canAct = Boolean(workerId) && (isSuperadmin || workerId === payload?.profile.id);
  const holdButton = (row: ProductionQueueRow, compact = false) => canAct && <button type="button" disabled={workingId !== null}
    onClick={() => setHoldTarget({ id: row.id, label: getProductionOrderLabel(row) })}
    className={`inline-flex items-center gap-2 rounded-xl border border-amber-200 bg-amber-50 font-black text-amber-800 hover:bg-amber-100 disabled:opacity-40 ${compact ? "px-3 py-2 text-xs" : "min-h-12 px-4 text-sm"}`}>
    <Pause size={compact ? 14 : 16} /> ພັກງານ
  </button>;

  return <div className="space-y-5">
    <header className="flex flex-wrap items-end justify-between gap-3">
      <div>
        <h1 className="text-3xl font-extrabold text-slate-900">ວຽກຂອງຂ້ອຍ</h1>
        <p className="mt-2 text-sm text-slate-500">ເຮັດທີລະງານ. ລຳດັບ: ງານເລີຍວັນສົ່ງຜະລິດ → ງານດ່ວນ → ວັນສົ່ງຜະລິດກ່ອນ → ເລກຄິວ.</p>
      </div>
      <div className="flex flex-wrap items-end gap-2">
        {isSuperadmin && <label className="text-xs font-bold text-slate-500">ເບິ່ງວຽກຂອງ
          <select value={workerId} onChange={event => { setSelectedWorker(event.target.value); try { localStorage.setItem(`production-planner:${payload?.profile.id}:queue`, event.target.value); } catch {} }}
            className="mt-1 block min-h-11 rounded-xl border border-slate-200 bg-white px-3 text-sm font-bold text-slate-900">
            {people.map(user => <option key={user.id} value={user.id}>{user.full_name}</option>)}
          </select>
        </label>}
        <button type="button" onClick={() => void load()} disabled={loading} className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 text-sm font-black disabled:opacity-50">
          <RefreshCw size={16} className={loading ? "animate-spin" : ""} />ໂຫຼດຄືນ
        </button>
      </div>
    </header>
    <ProductionQueueNav active="my-work" isSuperadmin={isSuperadmin} />
    {error && <p role="alert" className="rounded-2xl border border-rose-200 bg-rose-50 p-4 text-sm font-bold text-rose-700">{error}</p>}

    <section aria-label="ສະຫຼຸບ" className="grid gap-3 sm:grid-cols-3">
      <div className="rounded-2xl border border-slate-200 bg-white p-4"><div className="text-sm font-bold text-slate-500">ຄ້າງຂອງຂ້ອຍ</div><div className="mt-1 text-2xl font-extrabold text-slate-900">{work.pendingCount} ງານ</div><div className="text-sm text-slate-500">{work.pendingPieces.toLocaleString()} ຜືນ</div></div>
      <div className={`rounded-2xl border p-4 ${work.overdueCount ? "border-rose-200 bg-rose-50" : "border-slate-200 bg-white"}`}><div className={`text-sm font-bold ${work.overdueCount ? "text-rose-700" : "text-slate-500"}`}>ເລີຍວັນສົ່ງຜະລິດ</div><div className={`mt-1 text-2xl font-extrabold ${work.overdueCount ? "text-rose-800" : "text-slate-900"}`}>{work.overdueCount} ງານ</div></div>
      <div className="rounded-2xl border border-slate-200 bg-white p-4"><div className="text-sm font-bold text-slate-500">ວາງສຳເລັດມື້ນີ້</div><div className="mt-1 text-2xl font-extrabold text-slate-900">{work.doneToday} ງານ</div></div>
    </section>

    {loading && !payload ? <p role="status" className="rounded-3xl border border-slate-100 bg-white p-10 text-center font-bold text-slate-500">ກຳລັງໂຫຼດ...</p>
      : !focus ? <section className="rounded-3xl border border-dashed border-slate-300 bg-white p-10 text-center">
        <p className="text-lg font-extrabold text-slate-900">ບໍ່ມີງານວາງຜະລິດໃນຄິວ</p>
        <p className="mt-1 text-sm text-slate-500">{work.dispatch.length || work.held.length ? "ເບິ່ງງານລໍຖ້າສົ່ງ ຫຼື ງານທີ່ພັກໄວ້ດ້ານລຸ່ມ." : "ງານໃໝ່ຈະຂຶ້ນທີ່ນີ້ອັດຕະໂນມັດ."}</p>
      </section>
      : <FocusCard row={focus} active={focus.id === work.active?.id} today={today} names={names} working={workingId === focus.id} disabled={workingId !== null || !canAct}
          action={focusAction(focus)} holdButton={holdButton(focus)} />}

    <div className="flex flex-wrap items-start gap-5">
      <section aria-label="ງານຖັດໄປ" className="min-w-0 flex-[999_1_560px] overflow-hidden rounded-3xl border border-slate-100 bg-white shadow-sm">
        <div className="flex items-center justify-between border-b border-slate-100 bg-slate-50 px-5 py-4">
          <h2 className="text-sm font-black text-slate-700">ງານຖັດໄປ ({upcoming.length})</h2>
          <span className="text-xs font-bold text-slate-500">ເລີ່ມໄດ້ເມື່ອງານປັດຈຸບັນສຳເລັດ</span>
        </div>
        {!upcoming.length ? <p className="px-5 py-8 text-center text-sm font-bold text-slate-500">ບໍ່ມີງານຖັດໄປ</p>
          : <ol className="divide-y divide-slate-100">{upcoming.map((row, index) => <QueueItem key={row.id} row={row} position={index + 1} today={today} iconState={index === 0 && !work.active ? "next" : "todo"}
            trailing={holdButton(row, true)} />)}</ol>}
      </section>

      <div className="flex min-w-0 flex-[1_1_320px] flex-col gap-5">
        {work.dispatch.length > 0 && <section aria-label="ລໍຖ້າສົ່ງໂຮງງານ" className="overflow-hidden rounded-3xl border border-violet-100 bg-white shadow-sm">
          <div className="border-b border-violet-100 bg-violet-50 px-5 py-4"><h2 className="text-sm font-black text-violet-800">ລໍຖ້າກວດ ແລະ ສົ່ງໂຮງງານ ({work.dispatch.length})</h2></div>
          <ol className="divide-y divide-slate-100">{work.dispatch.map(row => <QueueItem key={row.id} row={row} today={today} iconState="next" trailing={canAct &&
            <button type="button" disabled={workingId !== null} onClick={() => setReviewId(row.id)}
              className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-700 px-3 py-2 text-xs font-black text-white hover:bg-emerald-800 disabled:opacity-40"><Send size={14} />ກວດກ່ອນສົ່ງ</button>} />)}</ol>
        </section>}
        <section aria-label="ງານທີ່ພັກໄວ້" className="overflow-hidden rounded-3xl border border-amber-100 bg-white shadow-sm">
          <div className="border-b border-amber-100 bg-amber-50 px-5 py-4">
            <h2 className="text-sm font-black text-amber-900">ງານທີ່ພັກໄວ້ ({work.held.length})</h2>
            <p className="mt-1 text-xs text-amber-800">ບໍ່ບັງຄິວ — ກັບເຂົ້າຄິວທີ່ລຳດັບເດີມເມື່ອແກ້ແລ້ວ</p>
          </div>
          {!work.held.length ? <p className="px-5 py-6 text-center text-sm font-bold text-slate-500">ບໍ່ມີງານທີ່ພັກໄວ້</p>
            : <ul className="divide-y divide-slate-100">{work.held.map(row => <li key={row.id} className="space-y-2 px-5 py-4">
              <div className="font-black text-slate-900">#{row.queue_number} · {getProductionOrderLabel(row)} <span className="text-xs font-bold text-slate-500">{getProductionQueueDeposit(row)?.team_name || getProductionQueueDeposit(row)?.customer_name}</span></div>
              <div className="text-sm font-bold text-amber-900">{row.on_hold_reason}</div>
              <div className="text-xs text-slate-500">ພັກເມື່ອ {formatProductionDate(row.on_hold_at)}{row.on_hold_by_user_id ? ` ໂດຍ ${names.get(row.on_hold_by_user_id) || "-"}` : ""}</div>
              {canAct && <button type="button" disabled={workingId !== null} onClick={() => void mutate(row.id, { action: "set_hold", hold: false }, "ກັບເຂົ້າຄິວແລ້ວ")}
                className="inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 text-xs font-black text-slate-700 hover:bg-slate-50 disabled:opacity-40">
                {workingId === row.id ? <RefreshCw size={14} className="animate-spin" /> : <Play size={14} />} ກັບເຂົ້າຄິວ
              </button>}
            </li>)}</ul>}
        </section>
      </div>
    </div>

    {holdTarget && <HoldDialog orderLabel={holdTarget.label} onCancel={() => setHoldTarget(null)} onConfirm={reason => mutate(holdTarget.id, { action: "set_hold", hold: true, reason }, "ພັກງານແລ້ວ")} />}
    {reviewId && <FactoryReview queueId={reviewId} userNameMap={names} onClose={() => setReviewId(null)} onConfirm={() => changeStatus(reviewId, "sent_to_factory", "ສົ່ງໂຮງງານແລ້ວ")} />}
  </div>;
}

function FocusCard({ row, active, today, names, working, disabled, action, holdButton }: {
  row: ProductionQueueRow; active: boolean; today: string; names: Map<string, string>; working: boolean; disabled: boolean;
  action: Action | null; holdButton: ReactNode;
}) {
  const d = getProductionQueueDeposit(row)!;
  const step = getProductionStep(row);
  const startedAt = step.index === 1 ? row.print_started_at : row.production_started_at;
  const Icon = action?.icon ?? Check;
  return <section aria-label={active ? "ງານທີ່ກຳລັງເຮັດ" : "ງານຖັດໄປທີ່ຕ້ອງເລີ່ມ"} className={`space-y-5 rounded-3xl border-2 bg-white p-5 shadow-sm sm:p-6 ${active ? "border-sky-500" : "border-emerald-500"}`}>
    <div className="flex flex-wrap items-start justify-between gap-4">
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-2">
          <span className={`rounded-full px-3 py-1 text-xs font-black ${active ? "bg-sky-100 text-sky-800" : "bg-emerald-100 text-emerald-800"}`}>{active ? "ກຳລັງເຮັດ" : "ງານຕໍ່ໄປ — ກົດເລີ່ມໄດ້ເລີຍ"}</span>
          {d.production_priority === "urgent" && <UrgentBadge />}
          <OrderTypeBadge orderCode={d.order_code} />
          <DueBadge daysOverdue={getProductionDaysOverdue(row, today)} />
        </div>
        <div className="mt-3 flex flex-wrap items-baseline gap-x-3 gap-y-1">
          <span className="text-3xl font-extrabold text-slate-900">#{row.queue_number}</span>
          <span className="text-2xl font-extrabold text-slate-900">{getProductionOrderLabel(row)}</span>
          <span className="text-base font-semibold text-slate-500">{d.team_name || d.customer_name}</span>
        </div>
      </div>
      <dl className="grid w-full grid-cols-3 gap-3 sm:w-auto sm:gap-5 sm:text-right">
        <div><dt className="text-xs font-bold text-slate-500">ຈຳນວນ</dt><dd className="text-base font-extrabold text-slate-900 sm:text-xl">{Number(row.workload_piece_qty).toLocaleString()} ຜືນ</dd></div>
        <div><dt className="text-xs font-bold text-slate-500">ວັນສົ່ງຜະລິດ</dt><dd className="text-base font-extrabold text-slate-900 sm:text-xl">{formatProductionDate(getProductionDueDate(row))}</dd></div>
        <div><dt className="text-xs font-bold text-slate-500">{active ? "ເລີ່ມເມື່ອ" : "ສົ່ງລູກຄ້າ"}</dt><dd className="text-base font-extrabold text-slate-900 sm:text-xl">{active ? formatProductionDate(startedAt) : formatProductionDate(d.delivery_date)}</dd></div>
      </dl>
    </div>
    <ol aria-label="ຂັ້ນຕອນ" className="grid gap-2 sm:grid-cols-4">
      {PRODUCTION_STEP_LABELS.map((label, index) => {
        const state = index < step.index ? "done" : index === step.index ? (step.started ? "now" : "next") : "todo";
        const worker = index === 0 ? row.pattern_user_id : index === 1 ? row.print_user_id : row.dispatch_user_id;
        return <li key={label} aria-current={state === "now" ? "step" : undefined} className={`flex items-center gap-3 rounded-2xl border px-3 py-3 ${state === "done" ? "border-emerald-200 bg-emerald-50" : state === "now" ? "border-2 border-sky-500 bg-sky-50" : state === "next" ? "border-emerald-300 bg-white" : "border-slate-200 bg-slate-50"}`}>
          <StepIcon index={index} state={state} />
          <span className="min-w-0"><span className="block text-sm font-black text-slate-900">{label}</span>
            <span className="block truncate text-xs text-slate-500">{state === "done" ? "ສຳເລັດ" : state === "now" ? "ກຳລັງເຮັດ" : state === "next" ? "ລໍຖ້າເລີ່ມ" : "ລໍຖ້າ"} · {names.get(worker || "") || "-"}</span></span>
        </li>;
      })}
    </ol>
    <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-4">
      <div className="flex flex-wrap gap-2">
        <Link prefetch={false} href={`/factory-production-queue/records/${row.id}`} className="inline-flex min-h-12 items-center gap-2 rounded-xl border border-slate-300 px-4 text-sm font-black text-slate-700 hover:bg-slate-50">
          <ClipboardList size={16} /> ເບິ່ງຂໍ້ມູນງານ
        </Link>
        {holdButton}
      </div>
      {action && <button type="button" disabled={disabled} onClick={action.run}
        className="inline-flex min-h-14 w-full items-center justify-center gap-2 rounded-2xl bg-emerald-700 px-7 sm:w-auto text-base font-black text-white hover:bg-emerald-800 disabled:cursor-not-allowed disabled:opacity-40">
        {working ? <RefreshCw size={18} className="animate-spin" /> : <Icon size={18} />}{working ? "ກຳລັງບັນທຶກ..." : action.label}
      </button>}
    </div>
  </section>;
}

function QueueItem({ row, position, today, trailing, iconState }: { row: ProductionQueueRow; position?: number; today: string; trailing?: ReactNode; iconState: StepState }) {
  const d = getProductionQueueDeposit(row)!;
  const days = getProductionDaysOverdue(row, today);
  const step = getProductionStep(row);
  return <li className={`flex flex-wrap items-center gap-3 px-5 py-3.5 ${days !== null && days > 0 ? "bg-rose-50/60" : ""}`}>
    {position !== undefined && <span className="w-6 text-sm font-black text-slate-500">{position}</span>}
    <StepIcon index={step.index} state={iconState} size="sm" decorative={false} />
    <div className="min-w-0 flex-[1_1_220px]">
      <div className="font-black text-slate-900">#{row.queue_number} · {getProductionOrderLabel(row)} <span className="text-xs font-bold text-slate-500">{d.team_name || d.customer_name}</span></div>
      <div className="mt-1 flex flex-wrap items-center gap-2 text-xs font-bold text-slate-500">
        <span>{PRODUCTION_STEP_LABELS[Math.min(step.index, 3)]}</span>
        <span>· ສົ່ງຜະລິດ {formatProductionDate(getProductionDueDate(row))}</span>
        {d.production_priority === "urgent" && <span className="text-rose-700">· ງານດ່ວນ</span>}
        <DueBadge daysOverdue={days} />
      </div>
    </div>
    <OrderTypeBadge orderCode={d.order_code} />
    <span className="w-20 text-right text-sm font-black tabular-nums text-slate-900">{Number(row.workload_piece_qty).toLocaleString()} ຜືນ</span>
    {trailing}
  </li>;
}
