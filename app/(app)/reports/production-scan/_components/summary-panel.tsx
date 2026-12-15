"use client";

import { useMemo, useState } from "react";
import * as XLSX from "xlsx";
import { Download, RefreshCw, Undo2 } from "lucide-react";
import toast from "react-hot-toast";
import {
  PRODUCTION_SCAN_STAGE_LABELS, formatLaosDateTime, getProductionScanRoleLabel, formatScanQty, summarizeProductionScanCredits,
  type ProductionScanCredit,
} from "@/lib/production-scan";
import { callProductionScanApi, currentLaosMonth, useProductionScanMonth } from "./production-scan-client";
import { STAGE_CHIP } from "./scan-panel";

const PAGE_SIZE = 50;
const MONTHS = Array.from({ length: 12 }, (_, index) => index + 1);

export function SummaryPanel() {
  const initial = useMemo(() => currentLaosMonth(), []);
  const [year, setYear] = useState(initial.year);
  const [month, setMonth] = useState(initial.month);
  const [workerFilter, setWorkerFilter] = useState("ALL");
  const [search, setSearch] = useState("");
  const [showVoided, setShowVoided] = useState(false);
  const [page, setPage] = useState(1);
  const { data, loading, error, reload } = useProductionScanMonth(year, month);

  const years = useMemo(() => Array.from({ length: Math.max(1, initial.year - 2025) }, (_, index) => initial.year - index), [initial.year]);
  const userName = (id: string | null) => (id && data?.userNames[id]) || "-";
  const teamName = useMemo(() => {
    const map = new Map((data?.orders ?? []).map(order => [order.id, order.team_name || order.customer_name || ""]));
    return (id: string) => map.get(id) || "";
  }, [data]);

  const liveCredits = useMemo(() => (data?.credits ?? []).filter(credit => !credit.voided_at), [data]);
  const totals = useMemo(() => summarizeProductionScanCredits(liveCredits), [liveCredits]);
  // Production staff plus helpers from other teams credited this month.
  const filterOptions = useMemo(() => {
    const production = data?.workers ?? [];
    const productionIds = new Set(production.map(worker => worker.id));
    const helpers = [...new Set((data?.credits ?? []).map(credit => credit.worker_user_id))]
      .filter(id => !productionIds.has(id))
      .map(id => {
        const person = data?.staff.find(item => item.id === id);
        return { id, fullName: `${data?.userNames[id] || "-"} (ຊ່ວຍງານ${person ? ` • ${getProductionScanRoleLabel(person.role)}` : ""})` };
      });
    return [...production, ...helpers];
  }, [data]);

  // Every production worker appears, even with no scans this month, plus anyone who has credit.
  const summaryRows = useMemo(() => {
    const ids = new Set([...(data?.workers ?? []).map(worker => worker.id), ...totals.keys()]);
    return [...ids]
      .filter(id => workerFilter === "ALL" || id === workerFilter)
      .map(id => totals.get(id) || { workerId: id, orderCount: 0, patternCount: 0, printCount: 0, pieces: 0 })
      .sort((a, b) => b.pieces - a.pieces);
  }, [data, totals, workerFilter]);
  const grand = summaryRows.reduce(
    (sum, row) => ({ pieces: sum.pieces + row.pieces, pattern: sum.pattern + row.patternCount, print: sum.print + row.printCount }),
    { pieces: 0, pattern: 0, print: 0 },
  );
  const orderCount = new Set(liveCredits.filter(credit => workerFilter === "ALL" || credit.worker_user_id === workerFilter).map(credit => credit.factory_deposit_order_id)).size;

  const details = useMemo(() => {
    const term = search.trim().toLowerCase();
    return (data?.credits ?? []).filter(credit =>
      (showVoided || !credit.voided_at)
      && (workerFilter === "ALL" || credit.worker_user_id === workerFilter)
      && (!term || credit.order_code.toLowerCase().includes(term) || teamName(credit.factory_deposit_order_id).toLowerCase().includes(term)));
  }, [data, showVoided, workerFilter, search, teamName]);
  const pageCount = Math.max(1, Math.ceil(details.length / PAGE_SIZE));
  const activePage = Math.min(page, pageCount);
  const visible = details.slice((activePage - 1) * PAGE_SIZE, activePage * PAGE_SIZE);

  const voidCredit = async (credit: ProductionScanCredit) => {
    const reason = window.prompt(`ເຫດຜົນທີ່ຍົກເລີກ ${credit.order_code} (${userName(credit.worker_user_id)})\nຖ້າສະແກນທັງສອງຂັ້ນພ້ອມກັນ ຈະຍົກເລີກທັງສອງຂັ້ນ`);
    if (reason === null) return;
    try {
      await callProductionScanApi({ method: "PATCH", body: JSON.stringify({ action: "void", batchId: credit.scan_batch_id, reason }) });
      toast.success("ຍົກເລີກແລ້ວ");
      void reload(true);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "ຍົກເລີກບໍ່ສຳເລັດ");
    }
  };

  const exportExcel = () => {
    const period = `${year}-${String(month).padStart(2, "0")}`;
    const summarySheet = summaryRows.map(row => ({
      "ພະນັກງານ": userName(row.workerId),
      "ຈຳນວນໃບ": row.orderCount,
      "ວາງ Pattern (ໃບ)": row.patternCount,
      "ວາງພ້ອມພິມ (ໃບ)": row.printCount,
      "ຍອດທີ່ໄດ້ (ຜືນ)": row.pieces,
    }));
    summarySheet.push({ "ພະນັກງານ": "ລວມ", "ຈຳນວນໃບ": orderCount, "ວາງ Pattern (ໃບ)": grand.pattern, "ວາງພ້ອມພິມ (ໃບ)": grand.print, "ຍອດທີ່ໄດ້ (ຜືນ)": grand.pieces });
    const detailSheet = details.map(credit => ({
      "ວັນເວລາ": formatLaosDateTime(credit.scanned_at),
      "ລະຫັດອໍເດີ້": credit.order_code,
      "ທີມ": teamName(credit.factory_deposit_order_id),
      "ໜ້າທີ່": PRODUCTION_SCAN_STAGE_LABELS[credit.stage],
      "ພະນັກງານ": userName(credit.worker_user_id),
      "ຈຳນວນອໍເດີ້ (ຜືນ)": Number(credit.piece_qty),
      "ຍອດທີ່ໄດ້ (ຜືນ)": Number(credit.credit_qty),
      "ຜູ້ສະແກນ": userName(credit.scanned_by_user_id),
      "ສະຖານະ": credit.voided_at ? `ຍົກເລີກ: ${credit.void_reason || "-"}` : "ນັບຍອດ",
    }));
    const book = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(book, XLSX.utils.json_to_sheet(summarySheet), "summary");
    XLSX.utils.book_append_sheet(book, XLSX.utils.json_to_sheet(detailSheet), "details");
    XLSX.writeFile(book, `production-scan-${period}.xlsx`);
  };

  const selectClass = "rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm font-bold text-slate-900";

  return (
    <div className="space-y-5">
      <section className="flex flex-wrap items-center gap-3 rounded-3xl border border-slate-100 bg-white p-4 shadow-sm">
        <select aria-label="ເດືອນ" value={month} onChange={event => { setMonth(Number(event.target.value)); setPage(1); }} className={selectClass}>
          {MONTHS.map(value => <option key={value} value={value}>ເດືອນ {value}</option>)}
        </select>
        <select aria-label="ປີ" value={year} onChange={event => { setYear(Number(event.target.value)); setPage(1); }} className={selectClass}>
          {years.map(value => <option key={value} value={value}>{value}</option>)}
        </select>
        <select aria-label="ພະນັກງານ" value={workerFilter} onChange={event => { setWorkerFilter(event.target.value); setPage(1); }} className={selectClass}>
          <option value="ALL">ພະນັກງານທັງໝົດ</option>
          {filterOptions.map(worker => <option key={worker.id} value={worker.id}>{worker.fullName}</option>)}
        </select>
        <div className="ml-auto flex gap-2">
          <button type="button" onClick={() => void reload()} disabled={loading} className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-black disabled:opacity-50">
            <RefreshCw size={16} className={loading ? "animate-spin" : ""} /> ໂຫຼດຄືນ
          </button>
          <button type="button" onClick={exportExcel} disabled={!data} className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-4 py-2.5 text-sm font-black text-white disabled:opacity-50">
            <Download size={16} /> ດາວໂຫຼດ XLSX
          </button>
        </div>
      </section>

      {error && <p role="alert" className="rounded-xl bg-rose-50 p-4 text-sm font-bold text-rose-700">{error}</p>}

      <section className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Card label="ຍອດລວມທີ່ໄດ້" value={`${formatScanQty(grand.pieces)} ຜືນ`} strong />
        <Card label="ຈຳນວນໃບສັ່ງຜະລິດ" value={`${orderCount} ໃບ`} />
        <Card label="ວາງ Pattern" value={`${grand.pattern} ໃບ`} />
        <Card label="ວາງພ້ອມພິມ" value={`${grand.print} ໃບ`} />
      </section>

      <section className="overflow-hidden rounded-3xl border border-slate-100 bg-white shadow-sm">
        <h2 className="border-b border-slate-100 bg-slate-50 p-4 font-black text-slate-700">ສະຫຼຸບຕາມພະນັກງານ</h2>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[640px] text-sm">
            <thead>
              <tr className="text-left text-xs text-slate-500">
                <th className="px-4 py-3 font-black">ພະນັກງານ</th>
                <th className="px-4 py-3 text-right font-black">ຈຳນວນໃບ</th>
                <th className="px-4 py-3 text-right font-black">ວາງ Pattern</th>
                <th className="px-4 py-3 text-right font-black">ວາງພ້ອມພິມ</th>
                <th className="px-4 py-3 text-right font-black">ຍອດທີ່ໄດ້</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading && !data ? (
                <tr><td colSpan={5} className="p-10 text-center text-slate-500">ກຳລັງໂຫຼດ...</td></tr>
              ) : summaryRows.length ? summaryRows.map(row => (
                <tr key={row.workerId}>
                  <td className="p-4 font-black text-slate-900">{userName(row.workerId)}</td>
                  <td className="p-4 text-right">{row.orderCount}</td>
                  <td className="p-4 text-right">{row.patternCount}</td>
                  <td className="p-4 text-right">{row.printCount}</td>
                  <td className="p-4 text-right font-black text-emerald-700">{formatScanQty(row.pieces)} ຜືນ</td>
                </tr>
              )) : <tr><td colSpan={5} className="p-10 text-center text-slate-500">ບໍ່ມີຂໍ້ມູນ</td></tr>}
            </tbody>
          </table>
        </div>
      </section>

      <section className="overflow-hidden rounded-3xl border border-slate-100 bg-white shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 bg-slate-50 p-4">
          <h2 className="font-black text-slate-700">ລາຍລະອຽດການສະແກນ ({details.length})</h2>
          <div className="flex flex-wrap items-center gap-3">
            <label className="inline-flex items-center gap-2 text-sm font-bold text-slate-600">
              <input type="checkbox" checked={showVoided} onChange={event => { setShowVoided(event.target.checked); setPage(1); }} />
              ສະແດງລາຍການທີ່ຍົກເລີກ
            </label>
            <input aria-label="ຄົ້ນຫາອໍເດີ້" value={search} onChange={event => { setSearch(event.target.value); setPage(1); }} placeholder="ຄົ້ນຫາອໍເດີ້ / ທີມ" className="min-w-0 rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm" />
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[900px] text-sm">
            <thead>
              <tr className="text-left text-xs text-slate-500">
                {["ວັນເວລາ", "ອໍເດີ້", "ໜ້າທີ່", "ພະນັກງານ", "ຈຳນວນອໍເດີ້", "ຍອດທີ່ໄດ້", "ຜູ້ສະແກນ", ""].map(label => <th key={label} className="px-4 py-3 font-black">{label}</th>)}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {visible.length ? visible.map(credit => (
                <tr key={credit.id} className={credit.voided_at ? "bg-slate-50 text-slate-400" : ""}>
                  <td className="whitespace-nowrap p-4">{formatLaosDateTime(credit.scanned_at)}</td>
                  <td className="p-4">
                    <p className={`font-black ${credit.voided_at ? "line-through" : "text-slate-900"}`}>{credit.order_code}</p>
                    <p className="text-xs text-slate-500">{teamName(credit.factory_deposit_order_id)}</p>
                  </td>
                  <td className="p-4"><span className={`rounded-md px-2 py-0.5 text-xs font-black ${STAGE_CHIP[credit.stage]}`}>{PRODUCTION_SCAN_STAGE_LABELS[credit.stage]}</span></td>
                  <td className="p-4 font-bold">{userName(credit.worker_user_id)}</td>
                  <td className="p-4">{formatScanQty(credit.piece_qty)} ຜືນ</td>
                  <td className="p-4 font-black text-emerald-700">{formatScanQty(credit.credit_qty)} ຜືນ</td>
                  <td className="p-4 text-xs">{userName(credit.scanned_by_user_id)}</td>
                  <td className="p-4 text-right">
                    {credit.voided_at ? (
                      <span className="text-xs font-bold" title={credit.void_reason || ""}>ຍົກເລີກໂດຍ {userName(credit.voided_by_user_id)}</span>
                    ) : data?.profile.canManage ? (
                      <button type="button" onClick={() => void voidCredit(credit)} className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2 py-1 text-xs font-black text-rose-600 hover:bg-rose-50">
                        <Undo2 size={12} /> ຍົກເລີກ
                      </button>
                    ) : null}
                  </td>
                </tr>
              )) : <tr><td colSpan={8} className="p-10 text-center text-slate-500">{loading ? "ກຳລັງໂຫຼດ..." : "ບໍ່ມີການສະແກນໃນເດືອນນີ້"}</td></tr>}
            </tbody>
          </table>
        </div>
        <div className="flex items-center justify-end gap-2 border-t border-slate-100 p-4 text-sm">
          <span className="text-slate-500">ໜ້າ {activePage}/{pageCount}</span>
          <button type="button" disabled={activePage <= 1} onClick={() => setPage(activePage - 1)} className="rounded-xl border px-3 py-2 disabled:opacity-40">ໜ້າກ່ອນໜ້າ</button>
          <button type="button" disabled={activePage >= pageCount} onClick={() => setPage(activePage + 1)} className="rounded-xl border px-3 py-2 disabled:opacity-40">ໜ້າຖັດໄປ</button>
        </div>
      </section>
    </div>
  );
}

function Card({ label, value, strong = false }: { label: string; value: string; strong?: boolean }) {
  return (
    <div className="rounded-3xl border border-slate-100 bg-white p-5 shadow-sm">
      <p className="text-xs font-bold text-slate-500">{label}</p>
      <p className={`mt-1 text-2xl font-black ${strong ? "text-emerald-700" : "text-slate-900"}`}>{value}</p>
    </div>
  );
}
