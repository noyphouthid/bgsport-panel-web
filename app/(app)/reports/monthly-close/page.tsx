"use client";

import { useEffect, useMemo, useState } from "react";
import toast from "react-hot-toast";
import * as XLSX from "xlsx";
import { ChevronLeft, ChevronRight, FileSpreadsheet, FileText, Lock, Printer, RefreshCw, Unlock } from "lucide-react";
import { fetchAllReportRows } from "@/lib/report-query";
import { isProfitInPeriod, profitDateKey, profitRecognitionError, PROFIT_RECOGNITION_BASIS, type ProfitRecognitionFields } from "@/lib/profit-recognition";
import { supabase } from "@/lib/supabase";
import { Card, controlClass, Field, primaryClass, secondaryClass, Tag, tdClass, thClass } from "../../personnel/_components/ui";
import { clampPage, PAGE_SIZE, Pager } from "../customer-delivery/_components/ui";
import { formatMoney, Notice, ProfitStatement } from "../_components/profit-statement";
import { exportReportDocumentAsPdf, openReportPrintWindow } from "../_lib";

type OrderRow = ProfitRecognitionFields & {
  id: string;
  order_code: string;
  order_date: string;
  status: "in_progress" | "completed";
  shipment_completed_at: string | null;
  net_total: number;
  factory_cost: number;
  balance: number;
};

type MonthlyClosingRow = {
  id: string;
  month_key: string;
  start_date: string;
  end_date: string;
  total_sales: number;
  total_cost: number;
  total_profit: number;
  total_orders: number;
  completed_orders: number;
  outstanding_balance: number;
  status: "draft" | "closed";
  notes: string | null;
  closed_at: string | null;
  closed_by_name: string | null;
  summary_snapshot?: { recognition_basis?: string };
};

function monthKeyOf(year: number, month: number) {
  return `${year}-${String(month).padStart(2, "0")}`;
}

function monthDateRange(year: number, month: number) {
  const start = `${year}-${String(month).padStart(2, "0")}-01`;
  const end = new Date(year, month, 0);
  const endDate = `${end.getFullYear()}-${String(end.getMonth() + 1).padStart(2, "0")}-${String(end.getDate()).padStart(2, "0")}`;
  return { start, endDate };
}

const formatDay = (key: string) => key.split("-").reverse().join("/");

function formatClosedAt(value: string) {
  return new Date(value).toLocaleString("en-GB", { timeZone: "Asia/Vientiane", day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });
}

const orderProfit = (row: OrderRow) => (Number(row.net_total) || 0) - (Number(row.factory_cost) || 0);

export default function MonthlyClosePage() {
  const now = new Date();
  const [month, setMonth] = useState(now.getMonth() + 1);
  const [year, setYear] = useState(now.getFullYear());
  const [orders, setOrders] = useState<OrderRow[]>([]);
  const [historyRows, setHistoryRows] = useState<MonthlyClosingRow[]>([]);
  const [notes, setNotes] = useState("");
  const [viewerName, setViewerName] = useState("");
  const [viewerUserId, setViewerUserId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [ready, setReady] = useState(false);
  const [requestedPage, setPage] = useState(0);
  const [exportingPdf, setExportingPdf] = useState(false);
  const [saving, setSaving] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const monthKey = monthKeyOf(year, month);
  const range = monthDateRange(year, month);

  const currentClosing = useMemo(
    () => historyRows.find((item) => item.month_key === monthKey) ?? null,
    [historyRows, monthKey]
  );

  const filteredOrders = useMemo(() => {
    return orders.filter((order) => isProfitInPeriod(order,year,month));
  }, [orders, year, month]);

  const summary = useMemo(() => {
    const totalSales = filteredOrders.reduce((sum, row) => sum + (Number(row.net_total) || 0), 0);
    const totalCost = filteredOrders.reduce((sum, row) => sum + (Number(row.factory_cost) || 0), 0);
    const totalProfit = totalSales - totalCost;
    const totalOrders = filteredOrders.length;
    const completedOrders = filteredOrders.filter((row) => Boolean(row.shipment_completed_at)).length;
    const outstandingBalance = filteredOrders.reduce((sum, row) => sum + (Number(row.balance) || 0), 0);
    const outstandingOrders = filteredOrders.filter((row) => Number(row.balance) > 0).length;

    const recognizedProfit = totalProfit;

    return {
      totalSales,
      totalCost,
      totalProfit,
      totalOrders,
      completedOrders,
      outstandingBalance,
      outstandingOrders,
      recognizedProfit,
    };
  }, [filteredOrders]);

  const loadPage = async () => {
    setLoading(true);
    setErrorMessage(null);

    const { data: sessionData } = await supabase.auth.getSession();
    const authUserId = sessionData.session?.user.id;

    const tasks = [
      fetchAllReportRows<OrderRow>((from, to) => supabase
        .from("orders")
        .select("id,order_code,order_date,status,shipment_completed_at,profit_recognized_at,has_transport_cod,cod_pending_count,net_total,factory_cost,balance,exclude_profit")
        .order("profit_recognized_at", { ascending: false, nullsFirst: false }).order("id").range(from,to)),
      supabase
        .from("monthly_closings")
        .select("id,month_key,start_date,end_date,total_sales,total_cost,total_profit,total_orders,completed_orders,outstanding_balance,status,notes,closed_at,closed_by_name,summary_snapshot")
        .order("month_key", { ascending: false }),
    ] as const;

    const [ordersResult, historyResult, userResult] = await Promise.all([
      tasks[0],
      tasks[1],
      authUserId
        ? supabase.from("users").select("id,full_name").eq("auth_user_id", authUserId).maybeSingle()
        : Promise.resolve({ data: null, error: null }),
    ]);

    if (ordersResult.error) {
      setErrorMessage(profitRecognitionError(ordersResult.error));
      setOrders([]);
      setHistoryRows([]);
      setReady(false);
      setLoading(false);
      return;
    }

    setReady(true);
    if (historyResult.error) {
      const tableMissing = historyResult.error.message.includes("Could not find the table");
      setErrorMessage(
        tableMissing
          ? "ຍັງບໍ່ພົບຕາຕະລາງ monthly_closings ກະລຸນາລັນ migration 20260331_create_monthly_closings.sql ກ່ອນ"
          : historyResult.error.message
      );
      setOrders((ordersResult.data ?? []) as OrderRow[]);
      setHistoryRows([]);
      setLoading(false);
      return;
    }

    setOrders((ordersResult.data ?? []) as OrderRow[]);
    const nextHistoryRows = (historyResult.data ?? []) as MonthlyClosingRow[];
    setHistoryRows(nextHistoryRows);
    setViewerName(String(userResult.data?.full_name || ""));
    setViewerUserId(userResult.data?.id ? String(userResult.data.id) : null);
    setNotes(nextHistoryRows.find((item) => item.month_key === monthKeyOf(year, month))?.notes || "");
    setLoading(false);
  };

  useEffect(() => {
    const timer = setTimeout(() => {
      void loadPage();
    }, 0);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const selectPeriod = (nextYear: number, nextMonth: number) => {
    setYear(nextYear);
    setMonth(nextMonth);
    setPage(0);
    setNotes(historyRows.find((item) => item.month_key === monthKeyOf(nextYear, nextMonth))?.notes || "");
  };

  const handleCloseMonth = async () => {
    if (loading || errorMessage) return toast.error(errorMessage || "ກະລຸນາລໍຖ້າໂຫຼດຍອດກຳໄລ");
    if (filteredOrders.length === 0) {
      toast.error("ບໍ່ມີອໍເດີໃນເດືອນນີ້");
      return;
    }

    setSaving(true);
    const payload = {
      month_key: monthKey,
      start_date: range.start,
      end_date: range.endDate,
      total_sales: summary.totalSales,
      total_cost: summary.totalCost,
      total_profit: summary.totalProfit,
      total_orders: summary.totalOrders,
      completed_orders: summary.completedOrders,
      outstanding_balance: summary.outstandingBalance,
      status: "closed" as const,
      notes: notes.trim() || null,
      closed_at: new Date().toISOString(),
      closed_by_user_id: viewerUserId,
      closed_by_name: viewerName || null,
      summary_snapshot: {
        recognition_basis: PROFIT_RECOGNITION_BASIS,
        orders: filteredOrders.map((row) => ({
          id: row.id,
          order_code: row.order_code,
          order_date: row.order_date,
          profit_recognized_at: row.profit_recognized_at,
          has_transport_cod: row.has_transport_cod,
          status: row.status,
          net_total: Number(row.net_total) || 0,
          factory_cost: Number(row.factory_cost) || 0,
          balance: Number(row.balance) || 0,
        })),
      },
    };

    const { error } = await supabase.from("monthly_closings").upsert(payload, { onConflict: "month_key" });
    setSaving(false);

    if (error) {
      toast.error(`ປິດຍອດບໍ່ສຳເລັດ: ${error.message}`);
      return;
    }

    toast.success(`ປິດຍອດເດືອນ ${monthKey} ແລ້ວ`);
    await loadPage();
  };

  const handleReopenMonth = async () => {
    if (!currentClosing) return;
    setSaving(true);
    const { error } = await supabase
      .from("monthly_closings")
      .update({
        status: "draft",
        notes: notes.trim() || null,
      })
      .eq("id", currentClosing.id);
    setSaving(false);

    if (error) {
      toast.error(`ເປີດເດືອນຄືນບໍ່ສຳເລັດ: ${error.message}`);
      return;
    }

    toast.success(`ເປີດເດືອນ ${monthKey} ຄືນແລ້ວ`);
    await loadPage();
  };

  const exportExcel = () => {
    const exportRows = filteredOrders.map((row) => ({
      "ເດືອນ": monthKey,
      "ວັນຮັບຮູ້ກຳໄລ": profitDateKey(row.profit_recognized_at),
      "ວັນທີສັ່ງ": row.order_date,
      "ລະຫັດອໍເດີ້": row.order_code,
      "ສົ່ງມອບສຳເລັດ": row.shipment_completed_at ? new Date(row.shipment_completed_at).toISOString().slice(0, 10) : "-",
      "ສະຖານະ": row.shipment_completed_at ? "ສົ່ງມອບສຳເລັດ" : "ຍັງບໍ່ສົ່ງມອບ",
      "ຍອດຂາຍ": Number(row.net_total) || 0,
      "ຕົ້ນທຶນ": Number(row.factory_cost) || 0,
      "ກຳໄລ": (Number(row.net_total) || 0) - (Number(row.factory_cost) || 0),
      "ຄ້າງຊຳລະ": Number(row.balance) || 0,
    }));

    exportRows.push({
      "ເດືອນ": monthKey,
      "ວັນຮັບຮູ້ກຳໄລ": monthKey,
      "ວັນທີສັ່ງ": "ສະຫຼຸບ",
      "ລະຫັດອໍເດີ້": `${summary.totalOrders} ອໍເດີ້`,
      "ສົ່ງມອບສຳເລັດ": `${summary.completedOrders} ອໍເດີ້`,
      "ສະຖານະ": `${summary.outstandingOrders} ອໍເດີ້ຄ້າງ`,
      "ຍອດຂາຍ": summary.totalSales,
      "ຕົ້ນທຶນ": summary.totalCost,
      "ກຳໄລ": summary.recognizedProfit,
      "ຄ້າງຊຳລະ": summary.outstandingBalance,
    });

    const ws = XLSX.utils.json_to_sheet(exportRows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "monthly_close");
    XLSX.writeFile(wb, `monthly-close-${monthKey}.xlsx`);
  };

  const reportDocument = {
    title: "ປິດຍອດຂາຍ-ກຳໄລປະຈໍາເດືອນ",
    subtitle: `ໄລຍະ: ${formatDay(range.start)} – ${formatDay(range.endDate)}`,
    summary: [
      { label: "ຍອດຂາຍລວມ", value: formatMoney(summary.totalSales) },
      { label: "ຕົ້ນທຶນລວມ", value: formatMoney(summary.totalCost) },
      { label: "ກຳໄລໃນເດືອນ", value: formatMoney(summary.recognizedProfit) },
      { label: "ອໍເດີຄ້າງຊຳລະ", value: `${summary.outstandingOrders} / ${summary.totalOrders}` },
    ],
    headers: ["ວັນຮັບຮູ້ກຳໄລ", "ລະຫັດອໍເດີ", "ສະຖານະ", "ຍອດຂາຍ", "ຕົ້ນທຶນ", "ກຳໄລ", "ຄ້າງຮັບ"],
    rows: filteredOrders.map((row) => [
      formatDay(profitDateKey(row.profit_recognized_at)),
      row.order_code,
      row.shipment_completed_at ? "ສົ່ງມອບສຳເລັດ" : "ຍັງບໍ່ສົ່ງມອບ",
      formatMoney(row.net_total),
      formatMoney(row.factory_cost),
      formatMoney(orderProfit(row)),
      formatMoney(row.balance),
    ]),
  };

  const handlePrint = () => {
    if (!openReportPrintWindow(reportDocument)) toast.error("ບໍ່ສາມາດເປີດໜ້າພິມໄດ້");
  };

  const handleExportPdf = async () => {
    setExportingPdf(true);
    try {
      await exportReportDocumentAsPdf(reportDocument, `monthly-close-${monthKey}.pdf`);
    } catch {
      toast.error("ສ້າງ PDF ບໍ່ສຳເລັດ");
    } finally {
      setExportingPdf(false);
    }
  };

  const yearOptions = [...new Set([
    ...Array.from({ length: 6 }, (_, index) => now.getFullYear() - 3 + index),
    ...historyRows.map((row) => Number(row.month_key.slice(0, 4))),
  ])].sort((a, b) => a - b);
  const stepMonth = (step: number) => {
    const next = new Date(year, month - 1 + step, 1);
    return { year: next.getFullYear(), month: next.getMonth() + 1 };
  };
  const [previousMonth, nextMonth] = [stepMonth(-1), stepMonth(1)];
  const isClosed = currentClosing?.status === "closed";
  const usesCurrentBasis = currentClosing?.summary_snapshot?.recognition_basis === PROFIT_RECOGNITION_BASIS;
  // Orders can still be edited after closing, so say so when the saved figures no longer match.
  const changedSinceClose = ready && isClosed && usesCurrentBasis && (
    Math.round(Number(currentClosing.total_profit)) !== Math.round(summary.totalProfit) ||
    Math.round(Number(currentClosing.total_sales)) !== Math.round(summary.totalSales) ||
    Number(currentClosing.total_orders) !== summary.totalOrders
  );
  const page = clampPage(requestedPage, filteredOrders.length);
  const margin = summary.totalSales ? (summary.totalProfit / summary.totalSales) * 100 : 0;

  return (
    <div className="space-y-5 text-[var(--theme-foreground)]">
      <header className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold">ປິດຍອດຂາຍ-ກຳໄລປະຈໍາເດືອນ</h1>
          <p className="mt-1 text-sm text-slate-500">ກວດຍອດຂາຍ ແລະ ກຳໄລຂອງເດືອນ ແລ້ວບັນທຶກປິດຍອດ</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={() => void loadPage()} disabled={loading} className={secondaryClass}><RefreshCw size={16} className={loading ? "motion-safe:animate-spin" : ""} />ໂຫຼດຄືນ</button>
          <button type="button" onClick={handlePrint} disabled={!filteredOrders.length} className={secondaryClass}><Printer size={16} />ພິມ</button>
          <button type="button" onClick={() => void handleExportPdf()} disabled={exportingPdf || !filteredOrders.length} className={secondaryClass}><FileText size={16} />{exportingPdf ? "ກຳລັງສ້າງ..." : "PDF"}</button>
          <button type="button" onClick={exportExcel} disabled={!filteredOrders.length} className={secondaryClass}><FileSpreadsheet size={16} />Excel</button>
        </div>
      </header>

      <div className="flex flex-wrap items-center gap-2">
        <button type="button" aria-label="ເດືອນກ່ອນ" disabled={!yearOptions.includes(previousMonth.year)} onClick={() => selectPeriod(previousMonth.year, previousMonth.month)} className={`${secondaryClass} !px-3`}><ChevronLeft size={18} /></button>
        <select aria-label="ເດືອນ" value={month} onChange={(event) => selectPeriod(year, Number(event.target.value))} className={`${controlClass} !w-auto font-bold`}>
          {Array.from({ length: 12 }, (_, index) => index + 1).map((value) => <option key={value} value={value}>ເດືອນ {value}</option>)}
        </select>
        <select aria-label="ປີ" value={year} onChange={(event) => selectPeriod(Number(event.target.value), month)} className={`${controlClass} !w-auto font-bold`}>
          {yearOptions.map((value) => <option key={value} value={value}>{value}</option>)}
        </select>
        <button type="button" aria-label="ເດືອນຕໍ່ໄປ" disabled={!yearOptions.includes(nextMonth.year)} onClick={() => selectPeriod(nextMonth.year, nextMonth.month)} className={`${secondaryClass} !px-3`}><ChevronRight size={18} /></button>
        {ready && !errorMessage ? <Tag tone={isClosed ? "green" : currentClosing ? "amber" : "gray"}>{isClosed ? "ປິດຍອດແລ້ວ" : currentClosing ? "ເປີດຍອດຄືນແລ້ວ" : "ຍັງບໍ່ປິດຍອດ"}</Tag> : null}
      </div>

      {errorMessage ? <Notice tone="error">{errorMessage}</Notice> : null}
      {isClosed && !usesCurrentBasis ? <Notice tone="warning">ຍອດປິດນີ້ໃຊ້ເກນກຳໄລເດີມ. ເປີດຍອດຄືນ ແລະ ປິດໃໝ່ເພື່ອຄິດຕາມວັນຮັບເງິນ COD.</Notice> : null}
      {changedSinceClose ? (
        <Notice tone="warning">
          ຂໍ້ມູນອໍເດີປ່ຽນຫຼັງປິດຍອດ. ຕອນປິດ: ຍອດຂາຍ {formatMoney(currentClosing.total_sales)}, ກຳໄລ {formatMoney(currentClosing.total_profit)}, {currentClosing.total_orders} ອໍເດີ. ຕົວເລກລຸ່ມນີ້ແມ່ນຂໍ້ມູນປັດຈຸບັນ.
        </Notice>
      ) : null}
      {loading && !ready ? <p role="status" className="py-16 text-center text-sm text-slate-500">ກຳລັງໂຫຼດ…</p> : null}

      {ready ? (
        <ProfitStatement
          title="ສະຫຼຸບຍອດເດືອນ"
          terms={[
            { label: "ຍອດຂາຍລວມ", value: summary.totalSales, note: `${summary.totalOrders.toLocaleString("en-US")} ອໍເດີ` },
            { label: "ຕົ້ນທຶນລວມ", value: summary.totalCost, note: "ຕົ້ນທຶນໂຮງງານ" },
          ]}
          result={{ label: "ກຳໄລໃນເດືອນ", value: summary.recognizedProfit, note: `${margin.toLocaleString("en-US", { maximumFractionDigits: 1 })}% ຂອງຍອດຂາຍ` }}
          stats={[
            { label: "ຈຳນວນອໍເດີ", value: summary.totalOrders.toLocaleString("en-US") },
            { label: "ສົ່ງມອບສຳເລັດ", value: summary.completedOrders.toLocaleString("en-US") },
            { label: "ອໍເດີຄ້າງຊຳລະ", value: summary.outstandingOrders.toLocaleString("en-US"), alert: summary.outstandingOrders > 0 },
            { label: "ຍອດຄ້າງຮັບ", value: formatMoney(summary.outstandingBalance), alert: summary.outstandingBalance > 0 },
          ]}
          footnote="ນັບອໍເດີຕາມວັນຮັບຮູ້ກຳໄລ. ອໍເດີ COD ນັບໃນເດືອນທີ່ກົດຮັບເງິນຄົບຈາກໜ້າລາຍການ COD."
        />
      ) : null}

      <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <Card title={`ປິດຍອດເດືອນ ${month}/${year}`}>
          <div className="space-y-4">
            {isClosed ? (
              <dl className="grid grid-cols-2 gap-4 text-sm">
                <div><dt className="text-xs text-slate-500">ປິດເມື່ອ</dt><dd className="mt-0.5 font-bold tabular-nums">{currentClosing.closed_at ? formatClosedAt(currentClosing.closed_at) : "-"}</dd></div>
                <div><dt className="text-xs text-slate-500">ຜູ້ປິດຍອດ</dt><dd className="mt-0.5 font-bold">{currentClosing.closed_by_name || "-"}</dd></div>
              </dl>
            ) : (
              <p className="text-sm text-slate-600">ກວດຕົວເລກ ແລະ ລາຍການອໍເດີໃຫ້ຖືກຕ້ອງກ່ອນ. ເມື່ອປິດຍອດ ລະບົບຈະບັນທຶກຕົວເລກຂອງເດືອນນີ້ໄວ້.</p>
            )}
            <Field label="ໝາຍເຫດ">
              <textarea value={notes} onChange={(event) => setNotes(event.target.value)} rows={3} readOnly={isClosed} placeholder={isClosed ? "ບໍ່ມີໝາຍເຫດ" : "ຈຸດສັງເກດກ່ອນປິດຍອດ (ຖ້າມີ)"} className={`${controlClass} read-only:opacity-70`} />
            </Field>
            <div className="flex justify-end">
              {isClosed ? (
                <button type="button" onClick={handleReopenMonth} disabled={saving} className={secondaryClass}><Unlock size={16} />ເປີດຍອດຄືນ</button>
              ) : (
                <button type="button" onClick={handleCloseMonth} disabled={saving || loading || !!errorMessage} className={primaryClass}><Lock size={16} />{saving ? "ກຳລັງປິດຍອດ..." : "ປິດຍອດເດືອນ"}</button>
              )}
            </div>
          </div>
        </Card>

        <Card title="ປະຫວັດປິດຍອດ" right={historyRows.length ? <span className="text-sm text-slate-500">{historyRows.length} ເດືອນ</span> : null}>
          {historyRows.length ? (
            <ul className="-m-5 max-h-80 overflow-y-auto">
              {historyRows.map((row) => (
                <li key={row.id} className="border-t border-[var(--theme-border)] first:border-t-0">
                  <button type="button" aria-current={row.month_key === monthKey ? "true" : undefined} onClick={() => selectPeriod(Number(row.month_key.slice(0, 4)), Number(row.month_key.slice(5)))}
                    className={`flex w-full items-center justify-between gap-4 px-5 py-3 text-left text-sm hover:bg-slate-50 ${row.month_key === monthKey ? "bg-slate-100" : ""}`}>
                    <span>
                      <span className="flex flex-wrap items-center gap-2 font-bold tabular-nums">{Number(row.month_key.slice(5))}/{row.month_key.slice(0, 4)}<Tag tone={row.status === "closed" ? "green" : "amber"}>{row.status === "closed" ? "ປິດແລ້ວ" : "ຮ່າງ"}</Tag></span>
                      <span className="mt-0.5 block text-xs text-slate-500">{row.closed_at ? formatClosedAt(row.closed_at) : "-"} • {row.closed_by_name || "-"}</span>
                    </span>
                    <span className="shrink-0 text-right tabular-nums">
                      <span className="block font-bold">ກຳໄລ {formatMoney(row.total_profit)}</span>
                      <span className="mt-0.5 block text-xs text-slate-500">ຍອດຂາຍ {formatMoney(row.total_sales)}</span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          ) : <p className="py-8 text-center text-sm text-slate-500">{loading ? "ກຳລັງໂຫຼດ…" : "ຍັງບໍ່ມີປະຫວັດປິດຍອດ"}</p>}
        </Card>
      </div>

      {ready ? (
        <Card title="ລາຍການອໍເດີໃນເດືອນ" right={<span className="text-sm text-slate-500">{formatDay(range.start)} – {formatDay(range.endDate)}</span>}>
          <div className="-m-5">
            <div className="overflow-x-auto">
              <table className="w-full min-w-[820px] text-sm">
                <thead className="bg-slate-50 text-slate-500">
                  <tr>
                    {["ວັນຮັບຮູ້ກຳໄລ", "ລະຫັດອໍເດີ", "ສະຖານະ"].map((header) => <th key={header} scope="col" className={thClass}>{header}</th>)}
                    {["ຍອດຂາຍ", "ຕົ້ນທຶນ", "ກຳໄລ", "ຄ້າງຮັບ"].map((header) => <th key={header} scope="col" className={`${thClass} !text-right`}>{header}</th>)}
                  </tr>
                </thead>
                <tbody className="tabular-nums">
                  {!filteredOrders.length ? <tr><td colSpan={7} className="px-4 py-12 text-center text-slate-500">ບໍ່ມີອໍເດີໃນເດືອນນີ້</td></tr> : null}
                  {filteredOrders.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE).map((row) => {
                    const profit = orderProfit(row);
                    return (
                      <tr key={row.id} className="border-t border-[var(--theme-border)] hover:bg-slate-50">
                        <td className={tdClass}>{formatDay(profitDateKey(row.profit_recognized_at))}</td>
                        <td className={`${tdClass} font-bold`}>{row.order_code}</td>
                        <td className={tdClass}><Tag tone={row.shipment_completed_at ? "green" : "amber"}>{row.shipment_completed_at ? "ສົ່ງມອບສຳເລັດ" : "ຍັງບໍ່ສົ່ງມອບ"}</Tag></td>
                        <td className={`${tdClass} text-right`}>{formatMoney(row.net_total)}</td>
                        <td className={`${tdClass} text-right`}>{formatMoney(row.factory_cost)}</td>
                        <td className={`${tdClass} text-right font-bold ${profit < 0 ? "text-rose-700" : ""}`}>{formatMoney(profit)}</td>
                        <td className={`${tdClass} text-right ${Number(row.balance) > 0 ? "font-bold text-rose-700" : "text-slate-500"}`}>{formatMoney(row.balance)}</td>
                      </tr>
                    );
                  })}
                </tbody>
                {filteredOrders.length ? (
                  <tfoot className="border-t border-[var(--theme-border)] bg-slate-50 font-bold tabular-nums">
                    <tr>
                      <td colSpan={3} className={tdClass}>ລວມທັງເດືອນ</td>
                      {[summary.totalSales, summary.totalCost, summary.totalProfit, summary.outstandingBalance].map((value, index) => <td key={index} className={`${tdClass} text-right`}>{formatMoney(value)}</td>)}
                    </tr>
                  </tfoot>
                ) : null}
              </table>
            </div>
            <Pager page={page} total={filteredOrders.length} onChange={setPage} />
          </div>
        </Card>
      ) : null}
    </div>
  );
}
