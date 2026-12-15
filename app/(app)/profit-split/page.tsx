"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import toast from "react-hot-toast";
import Swal from "sweetalert2";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { AlertTriangle, CheckCircle2, ChevronRight, Circle, Eye, EyeOff, LoaderCircle, Plus, ReceiptText, RefreshCw, Send, Settings2, Undo2 } from "lucide-react";
import { authenticatedFetch } from "@/lib/authenticated-fetch";
import { useDashboardPrivacy } from "@/lib/use-dashboard-privacy";
import { currentMonthKey, laoMonthName, monthLabel, shiftMonthKey, type ProfitSplitLineRow, type ProfitSplitMonth } from "@/lib/profit-split";
import { TransferDialog } from "./_components/transfer-dialog";
import { buildYearExport } from "@/lib/profit-split-export";
import type { ProfitSplitMovement } from "@/lib/profit-split";
import { exportReportDocumentAsPdf, openReportPrintWindow } from "../reports/_lib";
import {
  FUND_STYLES,
  ExportButtons,
  FundDot,
  PageHeader,
  downloadWorkbook,
  cardClass,
  formatLak,
  formatNumber,
  formatPercent,
  primaryButtonClass,
  readJson,
  secondaryButtonClass,
  useProfitSplitData,
} from "./_components/shared";

const HIDDEN = "••••••";

function monthStatus(month: ProfitSplitMonth) {
  if (month.outcome === "carry") return { label: `ຂາດທຶນ · ຍົກຍອດ ${formatNumber(month.carried_out_lak)}`, className: "bg-rose-50 text-rose-800" };
  if (month.outcome === "skip") return { label: "ຂາດທຶນ · ເວັ້ນເດືອນ", className: "bg-slate-100 text-slate-700" };
  if (month.allocatable_lak === 0) {
    return month.carried_out_lak > 0
      ? { label: `ຫັກຂາດທຶນ · ເຫຼືອ ${formatNumber(month.carried_out_lak)}`, className: "bg-amber-50 text-amber-800" }
      : { label: "ບໍ່ມີຍອດແບ່ງ", className: "bg-slate-100 text-slate-700" };
  }
  const done = month.lines.filter((line) => line.transferred_at).length;
  return done === month.lines.length
    ? { label: "ໂອນຄົບແລ້ວ", className: "bg-green-100 text-green-800" }
    : { label: `ແບ່ງແລ້ວ · ໂອນ ${done}/${month.lines.length}`, className: "bg-indigo-50 text-indigo-800" };
}

export default function ProfitSplitPage() {
  const { data, loading, error, reload } = useProfitSplitData();
  const { hideTotals, toggleTotals } = useDashboardPrivacy();
  const [year, setYear] = useState(() => Number(currentMonthKey().slice(0, 4)));
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [exporting, setExporting] = useState<"excel" | "pdf" | null>(null);
  const [transfer, setTransfer] = useState<{ month: ProfitSplitMonth; line: ProfitSplitLineRow | null } | null>(null);
  const money = (value: number) => (hideTotals ? HIDDEN : formatLak(value));
  const plain = (value: number) => (hideTotals ? HIDDEN : formatNumber(value));

  const months = useMemo(() => data?.months ?? [], [data]);
  const funds = useMemo(() => data?.funds ?? [], [data]);
  const latest = months.at(-1) ?? null;
  const nextMonthKey = latest ? shiftMonthKey(latest.month_key, 1) : null;
  const canSplitNext = !nextMonthKey || nextMonthKey <= currentMonthKey();

  const fundTotals = useMemo(() => {
    const balances = new Map((data?.balances ?? []).map((row) => [row.fund_id, row]));
    return new Map(funds.map((fund) => {
      const row = balances.get(fund.id);
      return [fund.id, {
        allocated: row?.allocated_lak ?? 0,
        transferred: row?.transferred_lak ?? 0,
        balance: row?.balance_lak ?? 0,
        spent: row?.moved_out_lak ?? 0,
        // Monthly shares of the last six split months, for the goal estimate.
        recent: months.slice(-6).map((month) => month.lines.find((line) => line.fund_id === fund.id)?.amount_lak ?? 0),
      }];
    }));
  }, [data, funds, months]);

  const pending = useMemo(() => {
    const lines = months.flatMap((month) => month.lines.filter((line) => !line.transferred_at).map((line) => ({ ...line, month_key: month.month_key })));
    return { count: lines.length, amount: lines.reduce((sum, line) => sum + line.amount_lak, 0), months: new Set(lines.map((line) => line.month_key)).size };
  }, [months]);

  const years = useMemo(() => {
    const set = new Set([Number(currentMonthKey().slice(0, 4)), ...months.map((month) => Number(month.month_key.slice(0, 4)))]);
    return [...set].sort((a, b) => b - a);
  }, [months]);

  const yearMonths = useMemo(() => {
    const byKey = new Map(months.map((month) => [month.month_key, month]));
    return Array.from({ length: 12 }, (_, index) => {
      const key = `${year}-${String(index + 1).padStart(2, "0")}`;
      return { key, month: index + 1, data: byKey.get(key) ?? null };
    });
  }, [months, year]);

  // Columns: active funds, plus any fund this year's lines used.
  const columns = useMemo(() => {
    const used = new Set(yearMonths.flatMap((row) => row.data?.lines.map((line) => line.fund_id) ?? []));
    return funds.filter((fund) => fund.is_active || used.has(fund.id));
  }, [funds, yearMonths]);

  const yearTotals = useMemo(() => {
    const split = yearMonths.filter((row) => row.data);
    return {
      net: split.reduce((sum, row) => sum + (row.data?.net_profit_lak ?? 0), 0),
      count: split.length,
      byFund: new Map(columns.map((fund) => [fund.id, split.reduce((sum, row) => sum + (row.data?.lines.find((line) => line.fund_id === fund.id)?.amount_lak ?? 0), 0)])),
    };
  }, [columns, yearMonths]);

  const chartData = useMemo(() => yearMonths.map((row) => ({
    label: laoMonthName(row.month).slice(0, 4),
    ...Object.fromEntries(columns.map((fund) => [fund.id, row.data?.lines.find((line) => line.fund_id === fund.id)?.amount_lak ?? 0])),
  })), [columns, yearMonths]);

  const yearExport = (movements: ProfitSplitMovement[] = []) =>
    data ? buildYearExport({ year, funds: data.funds, months: data.months, balances: data.balances, movements }) : null;

  const exportExcel = async () => {
    setExporting("excel");
    try {
      const { movements } = await readJson<{ movements: ProfitSplitMovement[] }>(await authenticatedFetch(`/api/profit-split/movements?year=${year}`));
      const report = yearExport(movements);
      if (report) await downloadWorkbook(report.sheets, `${report.fileBase}.xlsx`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Export ບໍ່ສຳເລັດ");
    } finally {
      setExporting(null);
    }
  };

  const exportPdf = async () => {
    const report = yearExport();
    if (!report) return;
    setExporting("pdf");
    try {
      await exportReportDocumentAsPdf(report.printable, `${report.fileBase}.pdf`);
    } catch {
      toast.error("ສ້າງ PDF ບໍ່ສຳເລັດ");
    } finally {
      setExporting(null);
    }
  };

  const print = () => {
    const report = yearExport();
    if (report && !openReportPrintWindow(report.printable)) toast.error("ກະລຸນາອະນຸຍາດໃຫ້ເປີດໜ້າຕ່າງໃໝ່ (popup) ເພື່ອພິມ");
  };

  const reopen = async (month: ProfitSplitMonth) => {
    const confirmed = await Swal.fire({
      icon: "warning",
      title: `ເປີດ ${monthLabel(month.month_key)} ຄືນ?`,
      text: "ຍອດແບ່ງຂອງເດືອນນີ້ຈະຖືກລຶບ ແລ້ວແບ່ງໃໝ່ໄດ້",
      showCancelButton: true,
      confirmButtonText: "ເປີດຄືນ",
      cancelButtonText: "ຍົກເລີກ",
      confirmButtonColor: "#be123c",
    });
    if (!confirmed.isConfirmed) return;
    setBusyKey(month.month_key);
    try {
      await readJson(await authenticatedFetch(`/api/profit-split/months?month=${month.month_key}`, { method: "DELETE" }));
      toast.success(`ເປີດ ${monthLabel(month.month_key)} ຄືນແລ້ວ`);
      await reload();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "ເປີດຄືນບໍ່ສຳເລັດ");
    } finally {
      setBusyKey(null);
    }
  };

  return (
    <div className="space-y-5">
      <PageHeader title="ແບ່ງກຳໄລ" description="ກຳໄລສຸດທິແຕ່ລະເດືອນຖືກແບ່ງເຂົ້າແຕ່ລະກອງ ຕາມສັດສ່ວນທີ່ຕັ້ງໄວ້">
        <button type="button" onClick={toggleTotals} className={secondaryButtonClass} aria-pressed={hideTotals}>
          {hideTotals ? <Eye size={16} /> : <EyeOff size={16} />} {hideTotals ? "ສະແດງຕົວເລກ" : "ຊ່ອນຕົວເລກ"}
        </button>
        <button type="button" onClick={() => void reload()} className={secondaryButtonClass} aria-label="ໂຫຼດໃໝ່">
          <RefreshCw size={16} className={loading ? "animate-spin" : ""} />
        </button>
        <Link href="/profit-split/settings" className={secondaryButtonClass}><Settings2 size={16} /> ຕັ້ງຄ່າ</Link>
        {canSplitNext && <Link href="/profit-split/allocate" className={primaryButtonClass}><Plus size={16} /> ປິດເດືອນ &amp; ແບ່ງກຳໄລ</Link>}
      </PageHeader>

      {error && <p role="alert" className="rounded-xl bg-rose-50 p-4 text-sm font-bold text-rose-700">{error}</p>}
      {loading && !data && <p className="flex items-center gap-2 text-sm font-bold text-slate-500"><LoaderCircle size={16} className="animate-spin" /> ກຳລັງໂຫຼດ...</p>}

      {data && (
        <>
          {pending.count > 0 && (
            <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm font-bold text-amber-800">
              <AlertTriangle size={18} aria-hidden="true" />
              <span className="flex-1">ຍັງບໍ່ໄດ້ໂອນ {pending.count} ລາຍການ ໃນ {pending.months} ເດືອນ ({money(pending.amount)})</span>
            </div>
          )}

          {months.length === 0 && (
            <div className={`${cardClass} text-center`}>
              <p className="font-black text-slate-900">ຍັງບໍ່ມີເດືອນທີ່ແບ່ງກຳໄລ</p>
              <p className="mt-1 text-sm text-slate-500">ກວດສັດສ່ວນໃນໜ້າຕັ້ງຄ່າ ແລ້ວກົດ &quot;ປິດເດືອນ &amp; ແບ່ງກຳໄລ&quot; ເພື່ອເລີ່ມ</p>
            </div>
          )}

          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <Stat label={latest ? `ກຳໄລສຸດທິ ${monthLabel(latest.month_key)}` : "ກຳໄລສຸດທິເດືອນລ່າສຸດ"} value={latest ? money(latest.net_profit_lak) : "-"}
              hint={latest ? (latest.source === "manual" ? "ປ້ອນເອງ" : "ຈາກບັນຊີລາຍຮັບ-ລາຍຈ່າຍ") : "ຍັງບໍ່ມີ"} negative={(latest?.net_profit_lak ?? 0) < 0} />
            <Stat label={`ກຳໄລລວມປີ ${year}`} value={money(yearTotals.net)} hint={`ແບ່ງແລ້ວ ${yearTotals.count} / 12 ເດືອນ`} negative={yearTotals.net < 0} />
            <Stat label="ລໍຖ້າໂອນ" value={money(pending.amount)} hint={`${pending.count} ລາຍການ`} />
            <Stat label="ຂາດທຶນຍົກຍອດ" value={money(latest?.carried_out_lak ?? 0)} hint={nextMonthKey ? `ຈະຫັກໃນ ${monthLabel(nextMonthKey)}` : "-"} negative={(latest?.carried_out_lak ?? 0) > 0} />
          </div>

          {funds.filter((fund) => fund.is_active && fund.goal_lak).map((fund) => {
            const totals = fundTotals.get(fund.id);
            const saved = totals?.balance ?? 0;
            const goal = fund.goal_lak ?? 0;
            const ratio = Math.min(saved / goal, 1);
            const remaining = Math.max(goal - saved, 0);
            const recent = totals?.recent ?? [];
            const average = recent.length ? recent.reduce((sum, value) => sum + value, 0) / recent.length : 0;
            const eta = remaining === 0 ? "ຮອດເປົ້າແລ້ວ" : recent.length < 3 ? "ຕ້ອງມີຂໍ້ມູນ 3 ເດືອນຂຶ້ນໄປ" : average <= 0 ? "-" : `ປະມານ ${formatNumber(Math.ceil(remaining / average))} ເດືອນ`;
            return (
              <section key={fund.id} className="space-y-4 rounded-3xl bg-slate-900 p-6 text-white shadow-sm">
                <div className="flex flex-wrap items-end justify-between gap-3">
                  <div>
                    <h2 className="text-sm font-bold text-slate-300">ເປົ້າໝາຍ · {fund.name} (ຍອດຄົງເຫຼືອ)</h2>
                    <p className="mt-1 text-3xl font-black">{money(saved)} <span className="text-base font-bold text-slate-400">/ {money(goal)}</span></p>
                  </div>
                  <p className="text-4xl font-black text-green-300">{hideTotals ? HIDDEN : `${(ratio * 100).toLocaleString("en-US", { maximumFractionDigits: 2 })}%`}</p>
                </div>
                <div className="h-3 overflow-hidden rounded-full bg-slate-700" role="progressbar" aria-label={`ຄວາມຄືບໜ້າ ${fund.name}`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(ratio * 100)}>
                  <div className="h-full rounded-full bg-green-300" style={{ width: `${Math.max(ratio * 100, saved > 0 ? 1 : 0)}%` }} />
                </div>
                <dl className="flex flex-wrap gap-x-8 gap-y-2 text-sm">
                  <div className="flex gap-2"><dt className="text-slate-400">ຍັງຂາດອີກ</dt><dd className="font-black">{money(remaining)}</dd></div>
                  <div className="flex gap-2"><dt className="text-slate-400">ສະເລ່ຍ/ເດືອນ (6 ເດືອນລ່າສຸດ)</dt><dd className="font-black">{money(average)}</dd></div>
                  <div className="flex gap-2"><dt className="text-slate-400">ຄາດວ່າຮອດເປົ້າ</dt><dd className="font-black">{eta}</dd></div>
                </dl>
              </section>
            );
          })}

          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            {funds.filter((fund) => fund.is_active || fundTotals.get(fund.id)?.balance).map((fund) => {
              const totals = fundTotals.get(fund.id);
              const waiting = (totals?.allocated ?? 0) - (totals?.transferred ?? 0);
              return (
                <Link key={fund.id} href={`/profit-split/funds/${fund.id}`} className={`${cardClass} block space-y-3 transition hover:border-slate-300`}>
                  <div className="flex items-center justify-between gap-2">
                    <h2 className="flex items-center gap-2 font-black text-slate-900"><FundDot color={fund.color} /> {fund.name}</h2>
                    <span className={`rounded-full px-2.5 py-1 text-xs font-black ${fund.is_active ? FUND_STYLES[fund.color].chip : "bg-slate-100 text-slate-500"}`}>
                      {fund.is_active ? formatPercent(fund.percent) : "ປິດໃຊ້"}
                    </span>
                  </div>
                  <div>
                    <p className="text-xs font-bold text-slate-500">ຍອດຄົງເຫຼືອ</p>
                    <p className={`text-2xl font-black ${(totals?.balance ?? 0) < 0 ? "text-rose-700" : "text-slate-900"}`}>{money(totals?.balance ?? 0)}</p>
                  </div>
                  <p className="flex flex-wrap justify-between gap-x-3 text-xs font-bold text-slate-500">
                    <span>ແບ່ງເຂົ້າ {plain(totals?.allocated ?? 0)} · ໃຊ້ອອກ {plain(totals?.spent ?? 0)}</span>
                    {waiting > 0 ? <span className="text-amber-700">ລໍຖ້າໂອນ {plain(waiting)}</span> : <span className="text-green-700">ໂອນຄົບ</span>}
                  </p>
                  <p className="flex items-center justify-end gap-1 text-xs font-black text-slate-600">ເບິ່ງບັນຊີ <ChevronRight size={14} /></p>
                </Link>
              );
            })}
          </div>

          <section className={`${cardClass} space-y-4`}>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="text-lg font-black text-slate-900">ບັນທຶກລາຍເດືອນ</h2>
              <div className="flex flex-wrap items-center gap-2">
              <ExportButtons onExcel={() => void exportExcel()} onPdf={() => void exportPdf()} onPrint={print} busy={exporting} />
              <label className="flex items-center gap-2 text-sm font-bold text-slate-600">
                ປີ
                <select value={year} onChange={(event) => setYear(Number(event.target.value))} className="rounded-xl border border-slate-200 bg-white px-3 py-2 font-black text-slate-900">
                  {years.map((value) => <option key={value} value={value}>{value}</option>)}
                </select>
              </label>
              </div>
            </div>

            {!hideTotals && yearTotals.count > 0 && (
              <div className="h-56">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={chartData} margin={{ top: 4, right: 8, left: 8, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e4e6e4" />
                    <XAxis dataKey="label" tick={{ fontSize: 12 }} />
                    <YAxis tick={{ fontSize: 12 }} width={72} tickFormatter={(value: number) => (value >= 1_000_000 ? `${value / 1_000_000}M` : formatNumber(value))} />
                    <Tooltip formatter={(value, name) => [formatLak(Number(value)), columns.find((fund) => fund.id === name)?.name ?? String(name)]} />
                    {columns.map((fund) => <Bar key={fund.id} dataKey={fund.id} stackId="funds" fill={FUND_STYLES[fund.color].hex} />)}
                  </BarChart>
                </ResponsiveContainer>
              </div>
            )}

            <div className="overflow-x-auto rounded-2xl border border-slate-100">
              <table className="w-full min-w-[960px] text-sm">
                <thead className="bg-slate-50 text-left text-xs font-black text-slate-600">
                  <tr>
                    <th scope="col" className="px-4 py-3">ເດືອນ</th>
                    <th scope="col" className="px-4 py-3 text-right">ກຳໄລສຸດທິ</th>
                    {columns.map((fund) => (
                      <th key={fund.id} scope="col" className="px-4 py-3 text-right">
                        <span className="inline-flex items-center gap-1.5"><FundDot color={fund.color} />{fund.name}</span>
                      </th>
                    ))}
                    <th scope="col" className="px-4 py-3">ສະຖານະ</th>
                    <th scope="col" className="px-4 py-3"><span className="sr-only">ຈັດການ</span></th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {yearMonths.map((row) => {
                    const month = row.data;
                    const status = month ? monthStatus(month) : null;
                    const isLatest = month && latest?.month_key === month.month_key;
                    return (
                      <tr key={row.key} className={month ? "" : "text-slate-400"}>
                        <th scope="row" className="px-4 py-3 text-left font-black text-slate-900">{laoMonthName(row.month)}</th>
                        <td className="px-4 py-3 text-right">
                          {month ? (
                            <>
                              <span className={`font-black ${month.net_profit_lak < 0 ? "text-rose-700" : "text-slate-900"}`}>{plain(month.net_profit_lak)}</span>
                              {month.carried_in_lak > 0 && <span className="block text-xs font-bold text-amber-700">ຫັກຂາດທຶນ −{plain(month.carried_in_lak)}</span>}
                              {month.source === "manual" && <span className="block text-xs font-bold text-slate-500" title={month.manual_reason ?? ""}>ປ້ອນເອງ</span>}
                            </>
                          ) : "—"}
                        </td>
                        {columns.map((fund) => {
                          const line = month?.lines.find((item) => item.fund_id === fund.id);
                          if (!line) return <td key={fund.id} className="px-4 py-3 text-right">—</td>;
                          const done = Boolean(line.transferred_at);
                          return (
                            <td key={fund.id} className="px-2 py-2 text-right">
                              <button type="button" onClick={() => month && setTransfer({ month, line })}
                                aria-label={`${fund.name} ${laoMonthName(row.month)} ${done ? "ໂອນແລ້ວ" : "ລໍຖ້າໂອນ"}`}
                                className={`inline-flex items-center justify-end gap-2 rounded-xl px-2 py-1.5 font-bold hover:bg-slate-100 ${done ? "text-slate-800" : "text-slate-900"}`}>
                                {plain(line.amount_lak)}
                                {line.slip_path && <ReceiptText size={14} className="text-slate-400" aria-hidden="true" />}
                                {done ? <CheckCircle2 size={18} className="text-green-600" aria-hidden="true" /> : <Circle size={18} className="text-amber-500" aria-hidden="true" />}
                              </button>
                            </td>
                          );
                        })}
                        <td className="px-4 py-3">
                          {status ? <span className={`whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-black ${status.className}`}>{status.label}</span>
                            : row.key === nextMonthKey && canSplitNext ? <Link href="/profit-split/allocate" className="text-xs font-black text-slate-700 underline">ແບ່ງເດືອນນີ້</Link>
                            : <span className="text-xs font-bold">ຍັງບໍ່ແບ່ງ</span>}
                        </td>
                        <td className="space-x-1 whitespace-nowrap px-4 py-3 text-right">
                          {month && month.lines.filter((line) => !line.transferred_at).length > 1 && (
                            <button type="button" onClick={() => setTransfer({ month, line: null })}
                              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-black text-slate-700 hover:bg-slate-50">
                              <Send size={14} /> ໂອນທັງໝົດ
                            </button>
                          )}
                          {isLatest && month.lines.every((line) => !line.transferred_at) && (
                            <button type="button" onClick={() => void reopen(month)} disabled={Boolean(busyKey)}
                              className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1.5 text-xs font-black text-rose-700 disabled:opacity-40">
                              <Undo2 size={14} /> ເປີດຄືນ
                            </button>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
                <tfoot className="bg-slate-900 text-white">
                  <tr>
                    <th scope="row" className="px-4 py-3 text-left font-black">ລວມປີ {year}</th>
                    <td className="px-4 py-3 text-right font-black">{plain(yearTotals.net)}</td>
                    {columns.map((fund) => <td key={fund.id} className="px-4 py-3 text-right font-black">{plain(yearTotals.byFund.get(fund.id) ?? 0)}</td>)}
                    <td className="px-4 py-3" colSpan={2} />
                  </tr>
                </tfoot>
              </table>
            </div>
            <p className="text-xs font-bold text-slate-500">ກົດທີ່ຈຳນວນເງິນເພື່ອບັນທຶກການໂອນ ພ້ອມສະລິບ. ເປີດຄືນໄດ້ສະເພາະເດືອນລ່າສຸດທີ່ຍັງບໍ່ໄດ້ໂອນ.</p>
          </section>
        </>
      )}

      {transfer && data && (
        <TransferDialog month={transfer.month} line={transfer.line} funds={data.funds} onClose={() => setTransfer(null)}
          onSaved={() => { setTransfer(null); void reload(); }} />
      )}
    </div>
  );
}

function Stat({ label, value, hint, negative = false }: { label: string; value: string; hint: string; negative?: boolean }) {
  return (
    <div className={cardClass}>
      <p className="text-xs font-bold text-slate-500">{label}</p>
      <p className={`mt-2 text-2xl font-black ${negative ? "text-rose-700" : "text-slate-900"}`}>{value}</p>
      <p className="mt-1 text-xs font-bold text-slate-500">{hint}</p>
    </div>
  );
}
