"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import * as XLSX from "xlsx";
import { Banknote, ChevronDown, CircleHelp, Download, FileDown, Landmark, LoaderCircle, Printer, RotateCcw, Search, SlidersHorizontal, Zap } from "lucide-react";
import { authenticatedFetch } from "@/lib/authenticated-fetch";
import { fetchAllReportRows } from "@/lib/report-query";
import { buildProfitChannelMap, getProfitChannel, PROFIT_CHANNELS, PROFIT_CHANNEL_LABELS, type ProfitChannel, type ProfitChannelFilter, type ProfitChannelRequest, type ProfitChannelNote } from "@/lib/profit-channels";
import { countsTowardProfit, isProfitInPeriod, profitDateKey, profitRecognitionError, recognizedProfit, type ProfitRecognitionFields } from "@/lib/profit-recognition";
import { METHOD_LABELS, type OrderReceipt } from "@/lib/money-accounts";
import { supabase } from "@/lib/supabase";
import type { AppRole } from "@/lib/access-control";
import { useOrderTypeOptions } from "@/lib/order-code-options";
import { useViewerProfile } from "@/lib/viewer-profile";
import {
  type MonthFilter,
  type PrefixFilter,
  type WorkflowStatusFilter,
  buildMonthOptions,
  buildYearOptions,
  exportReportDocumentAsPdf,
  getWorkflowStatus,
  getWorkflowStatusLabel,
  matchSelectedPrefixes,
  openReportPrintWindow,
  periodRange,
  toDateOnly,
  togglePrefix,
} from "../_lib";

type ReportOrder = ProfitRecognitionFields & {
  id: string;
  order_code: string;
  order_date: string;
  status: "in_progress" | "completed";
  closed_at?: string | null;
  production_completed_at: string | null;
  shipment_completed_at: string | null;
  shipment_status: "pending" | "shipped";
  admin_user_id: string | null;
  short_qty: number;
  long_qty: number;
  free_qty: number;
  net_total: number;
  factory_cost: number;
  balance: number | null;
  customer_phone: string | null;
  customer_whatsapp: string | null;
  factory_bill_code: string | null;
  factory_production_is_rush: boolean | null;
};

type UserOption = {
  id: string;
  full_name: string;
  role: AppRole;
};

type FactoryCostFilter = "all" | "missing_cost" | "has_cost";
type ReportDateField = "profit_recognized_at" | "shipment_completed_at" | "order_date" | "production_completed_at";
type ReceiptsState = { status: "idle" | "loading" | "ready" | "error"; error?: string };

const DATE_FIELD_OPTIONS: Array<{ value: ReportDateField; label: string }> = [
  { value: "profit_recognized_at", label: "ວັນຮັບຮູ້ກຳໄລ (COD ຕາມວັນຮັບເງິນ)" },
  { value: "shipment_completed_at", label: "ວັນທີຈັດສົ່ງສຳເລັດ" },
  { value: "order_date", label: "ວັນທີສັ່ງ" },
  { value: "production_completed_at", label: "ວັນທີຜະລິດສຳເລັດ" },
];

// Literal class names so Tailwind keeps them. Blue, teal and cyan render green
// in this theme, so statuses and methods use amber, indigo, sky and slate.
const STATUS_STYLES: Record<Exclude<WorkflowStatusFilter, "all">, string> = {
  in_progress: "bg-amber-50 text-amber-800 ring-amber-200",
  production_completed: "bg-indigo-50 text-indigo-800 ring-indigo-200",
  shipment_completed: "bg-sky-50 text-sky-800 ring-sky-200",
  completed: "bg-slate-100 text-slate-700 ring-slate-200",
};
const METHOD_BAR: Record<keyof OrderReceipt, { bar: string; dot: string; icon: typeof Banknote }> = {
  cash: { bar: "bg-amber-500", dot: "bg-amber-500", icon: Banknote },
  transfer: { bar: "bg-sky-600", dot: "bg-sky-600", icon: Landmark },
  unknown: { bar: "bg-slate-300", dot: "bg-slate-300", icon: CircleHelp },
};
const RECEIPT_METHODS: Array<keyof OrderReceipt> = ["cash", "transfer", "unknown"];
const PAGE_SIZE = 100;
const RECEIPT_CHUNK = 2000;

const controlClass = "w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm font-bold text-slate-900 outline-none focus:border-slate-400 focus:ring-2 focus:ring-slate-100";
const labelClass = "mb-1 block text-[11px] font-black uppercase tracking-wide text-slate-500";
const cardClass = "rounded-2xl border border-slate-200/70 bg-white shadow-sm";
const outlineButton = "inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-sm font-black text-slate-700 hover:bg-slate-50 disabled:opacity-40";

const fmt = (value: number) => Math.round(value || 0).toLocaleString("en-US");
const pct = (part: number, whole: number) => (whole > 0 ? (part / whole) * 100 : 0);
const qtyOf = (row: ReportOrder) => (Number(row.short_qty) || 0) + (Number(row.long_qty) || 0) + (Number(row.free_qty) || 0);

function normalizeDigits(value: string | null | undefined) {
  return String(value || "").replace(/\D/g, "");
}

function getComparableDate(value: string | null | undefined, field: ReportDateField) {
  if (!value) return null;
  const parsed = new Date(field === "order_date" ? `${value}T00:00:00` : value);
  if (Number.isNaN(parsed.getTime())) return null;
  return parsed.toISOString();
}

function matchesSearch(row: ReportOrder, query: string) {
  const normalizedQuery = query.trim().toLowerCase();
  if (!normalizedQuery) return true;
  const queryDigits = normalizeDigits(query);
  const textHaystacks = [
    row.order_code,
    row.factory_bill_code || "",
    row.customer_phone || "",
    row.customer_whatsapp || "",
  ].map((value) => String(value || "").toLowerCase());

  if (textHaystacks.some((value) => value.includes(normalizedQuery))) return true;
  if (!queryDigits) return false;
  const digitHaystacks = [row.order_code, row.factory_bill_code, row.customer_phone, row.customer_whatsapp].map(normalizeDigits);
  return digitHaystacks.some((value) => value.includes(queryDigits));
}

function buildPeriodLabel(month: MonthFilter, year: number) {
  return month === "ALL" ? `ALL / ${year}` : `${String(month).padStart(2, "0")} / ${year}`;
}

export default function SalesProfitReportPage() {
  const now = new Date();
  const reportRef = useRef<HTMLDivElement | null>(null);
  const [month, setMonth] = useState<MonthFilter>(now.getMonth() + 1);
  const [year, setYear] = useState(now.getFullYear());
  const [selectedPrefixes, setSelectedPrefixes] = useState<PrefixFilter[]>([]);
  const [dateField, setDateField] = useState<ReportDateField>("profit_recognized_at");
  const [workflowStatus, setWorkflowStatus] = useState<WorkflowStatusFilter>("all");
  const [factoryCostFilter, setFactoryCostFilter] = useState<FactoryCostFilter>("all");
  const [adminFilter, setAdminFilter] = useState("all");
  const [rushFilter, setRushFilter] = useState<"all" | "rush" | "normal">("all");
  const [channelFilter, setChannelFilter] = useState<ProfitChannelFilter>("all");
  const [searchTerm, setSearchTerm] = useState("");
  const [showMoreFilters, setShowMoreFilters] = useState(false);
  const [visible, setVisible] = useState(PAGE_SIZE);

  const [rows, setRows] = useState<ReportOrder[]>([]);
  const [channels, setChannels] = useState<Map<string, ProfitChannel>>(new Map());
  const [adminOptions, setAdminOptions] = useState<UserOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState<string | null>(null);
  const [exportingPdf, setExportingPdf] = useState(false);
  // Money received per order (cash / transfer / unknown), fetched as needed.
  const [receipts, setReceipts] = useState<Map<string, OrderReceipt>>(new Map());
  // Orders whose receipts have come back (with or without any money).
  const [fetchedIds, setFetchedIds] = useState<Set<string>>(new Set());
  const [receiptsState, setReceiptsState] = useState<ReceiptsState>({ status: "idle" });
  const requestedReceipts = useRef<Set<string>>(new Set());
  // Cash and transfer totals are shown to a superadmin only (the API agrees).
  const canSeeReceipts = useViewerProfile()?.role === "superadmin";
  const { options: orderTypeOptions } = useOrderTypeOptions(true);
  const prefixChipOptions = useMemo(() => [...orderTypeOptions, "OTHER"] as PrefixFilter[], [orderTypeOptions]);
  const adminNames = useMemo(() => new Map(adminOptions.map((user) => [user.id, user.full_name])), [adminOptions]);

  const load = async () => {
    setLoading(true);
    setErr(null);
    requestedReceipts.current = new Set();
    setReceipts(new Map());
    setFetchedIds(new Set());
    setReceiptsState({ status: "idle" });

    const [{ data: orderData, error: orderError }, { data: userData, error: userError }, { data: requestData, error: requestError }, { data: noteData, error: noteError }] = await Promise.all([
      fetchAllReportRows<ReportOrder>((from, to) => supabase
        .from("orders")
        .select("id,order_code,order_date,status,closed_at,production_completed_at,shipment_completed_at,profit_recognized_at,has_transport_cod,cod_pending_count,shipment_status,admin_user_id,short_qty,long_qty,free_qty,net_total,factory_cost,balance,customer_phone,customer_whatsapp,factory_bill_code,factory_production_is_rush,exclude_profit")
        .order("profit_recognized_at", { ascending: false, nullsFirst: false }).order("id").range(from,to)),
      supabase
        .from("users")
        .select("id,full_name,role")
        .eq("is_active", true)
        .in("role", ["superadmin", "admin", "manager", "staff"])
        .order("full_name", { ascending: true }),
      fetchAllReportRows<ProfitChannelRequest>((from, to) => supabase
        .from("shipment_delivery_requests")
        .select("id,order_id,delivery_method,status,delivered_at,approved_at,created_at")
        .in("status", ["approved", "delivered"])
        .order("id").range(from, to)),
      fetchAllReportRows<ProfitChannelNote>((from, to) => supabase
        .from("transport_notes")
        .select("id,order_id,delivery_request_id,transport_deposited_at")
        .is("delivery_request_id", null)
        .not("order_id", "is", null)
        .not("transport_deposited_at", "is", null)
        .order("id").range(from, to)),
    ]);

    const reportError = orderError || requestError || noteError;
    if (reportError) {
      setErr(profitRecognitionError(reportError));
      setRows([]);
      setChannels(new Map());
      setLoading(false);
      return;
    }

    if (userError) {
      setErr(userError.message);
      setAdminOptions([]);
    } else {
      setAdminOptions((userData ?? []) as UserOption[]);
    }

    setChannels(buildProfitChannelMap(requestData ?? [], noteData ?? []));
    setRows((orderData ?? []) as ReportOrder[]);
    setLoading(false);
  };

  useEffect(() => {
    const timer = setTimeout(() => {
      void load();
    }, 0);
    return () => clearTimeout(timer);
  }, []);

  const filteredRows = useMemo(() => {
    const { start, endExclusive } = periodRange(year, month);
    return rows.filter((row) => {
      // Sponsorship and remake orders stay out of sales and profit totals entirely.
      if (!countsTowardProfit(row)) return false;
      if (dateField === "profit_recognized_at") {
        if (!isProfitInPeriod(row,year,month)) return false;
      } else {
        const effectiveDate = getComparableDate(row[dateField], dateField);
        if (!effectiveDate || !(effectiveDate >= start && effectiveDate < endExclusive)) return false;
      }
      if (!matchSelectedPrefixes(row.order_code, selectedPrefixes)) return false;
      if (channelFilter !== "all" && getProfitChannel(row, channels) !== channelFilter) return false;
      if (adminFilter !== "all" && row.admin_user_id !== adminFilter) return false;
      if (!matchesSearch(row, searchTerm)) return false;
      if (workflowStatus !== "all" && getWorkflowStatus(row) !== workflowStatus) return false;
      if (factoryCostFilter === "missing_cost" && Number(row.factory_cost || 0) > 0) return false;
      if (factoryCostFilter === "has_cost" && Number(row.factory_cost || 0) <= 0) return false;
      if (rushFilter === "rush" && !row.factory_production_is_rush) return false;
      if (rushFilter === "normal" && row.factory_production_is_rush) return false;
      return true;
    });
  }, [rows, month, year, dateField, selectedPrefixes, adminFilter, searchTerm, workflowStatus, factoryCostFilter, rushFilter, channelFilter, channels]);

  // Fetch the receipts of orders not fetched yet, shortly after filters settle.
  // Without the money-account migrations the columns show a notice instead.
  useEffect(() => {
    if (!canSeeReceipts || loading || receiptsState.status === "error") return;
    const missing = filteredRows.map((row) => row.id).filter((id) => !requestedReceipts.current.has(id));
    if (!missing.length) return;
    const timer = setTimeout(() => {
      for (const id of missing) requestedReceipts.current.add(id);
      setReceiptsState({ status: "loading" });
      void (async () => {
        try {
          const found = new Map<string, OrderReceipt>();
          for (let index = 0; index < missing.length; index += RECEIPT_CHUNK) {
            const response = await authenticatedFetch("/api/money/order-receipts", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ orderIds: missing.slice(index, index + RECEIPT_CHUNK) }),
            });
            const body = (await response.json().catch(() => ({}))) as { byOrder?: Record<string, OrderReceipt>; error?: string };
            if (!response.ok) throw new Error(body.error || "ໂຫຼດຂໍ້ມູນການຮັບເງິນບໍ່ສຳເລັດ");
            for (const [id, receipt] of Object.entries(body.byOrder ?? {})) found.set(id, receipt);
          }
          setReceipts((current) => new Map([...current, ...found]));
          setFetchedIds((current) => new Set([...current, ...missing]));
          setReceiptsState({ status: "ready" });
        } catch (error) {
          for (const id of missing) requestedReceipts.current.delete(id);
          setReceiptsState({ status: "error", error: error instanceof Error ? error.message : "ໂຫຼດຂໍ້ມູນການຮັບເງິນບໍ່ສຳເລັດ" });
        }
      })();
    }, 300);
    return () => clearTimeout(timer);
  }, [filteredRows, loading, receiptsState.status, canSeeReceipts]);

  // Shown so a lower total is not mistaken for missing data.
  const excludedCount = useMemo(() => {
    const { start, endExclusive } = periodRange(year, month);
    return rows.filter((row) => {
      if (countsTowardProfit(row)) return false;
      if (dateField === "profit_recognized_at") return isProfitInPeriod({ ...row, exclude_profit: false }, year, month);
      const effectiveDate = getComparableDate(row[dateField], dateField);
      return Boolean(effectiveDate && effectiveDate >= start && effectiveDate < endExclusive);
    }).length;
  }, [rows, year, month, dateField]);

  const summary = useMemo(() => {
    const totalSales = filteredRows.reduce((sum, row) => sum + (Number(row.net_total) || 0), 0);
    const totalCost = filteredRows.reduce((sum, row) => sum + (Number(row.factory_cost) || 0), 0);
    const totalShirts = filteredRows.reduce((sum, row) => sum + qtyOf(row), 0);
    const totalOrders = filteredRows.length;
    const totalProfit = filteredRows.reduce((sum, row) => sum + recognizedProfit(row, year, month), 0);
    const outstanding = filteredRows.reduce((sum, row) => sum + Math.max(0, Number(row.balance) || 0), 0);
    const missingCost = filteredRows.filter((row) => Number(row.factory_cost || 0) <= 0).length;
    const byChannel: Record<ProfitChannel, { profit: number; orders: number }> = {
      cod: { profit: 0, orders: 0 }, transport: { profit: 0, orders: 0 },
      pickup: { profit: 0, orders: 0 }, unknown: { profit: 0, orders: 0 },
    };
    for (const row of filteredRows) {
      const channel = byChannel[getProfitChannel(row, channels)];
      channel.profit += recognizedProfit(row, year, month);
      channel.orders += 1;
    }
    return { totalSales, totalCost, totalShirts, totalOrders, totalProfit, outstanding, missingCost, byChannel };
  }, [filteredRows, year, month, channels]);

  const receivedTotals = useMemo(() => {
    const totals: OrderReceipt = { cash: 0, transfer: 0, unknown: 0 };
    let complete = true;
    for (const row of filteredRows) {
      if (!fetchedIds.has(row.id)) { complete = false; continue; }
      const receipt = receipts.get(row.id);
      if (!receipt) continue;
      totals.cash += receipt.cash;
      totals.transfer += receipt.transfer;
      totals.unknown += receipt.unknown;
    }
    return { ...totals, total: totals.cash + totals.transfer + totals.unknown, complete };
  }, [filteredRows, receipts, fetchedIds]);
  const receiptsReady = canSeeReceipts && receiptsState.status !== "error" && receivedTotals.complete && receiptsState.status !== "loading";
  // Order rows: 11 columns, plus cash / transfer / unknown for a superadmin.
  const columnCount = canSeeReceipts ? 14 : 11;
  const headerRows = canSeeReceipts ? 2 : 1;

  const visibleChannels = PROFIT_CHANNELS.filter((channel) => channel !== "unknown" || summary.byChannel.unknown.orders > 0);
  const channelSummary = visibleChannels.map((channel) => ({
    label: `ກຳໄລ: ${PROFIT_CHANNEL_LABELS[channel]}`,
    value: summary.byChannel[channel].profit.toLocaleString(),
  }));
  const channelFilterLabel = channelFilter === "all" ? "ທັງໝົດ" : PROFIT_CHANNEL_LABELS[channelFilter];

  const periodLabel = buildPeriodLabel(month, year);
  const prefixSummary = selectedPrefixes.length === 0 ? "ALL" : selectedPrefixes.join(", ");
  const dateFieldLabel = DATE_FIELD_OPTIONS.find((item) => item.value === dateField)?.label || "ວັນທີ";
  const margin = pct(summary.totalProfit, summary.totalSales);

  const extraFilterCount = [
    workflowStatus !== "all",
    factoryCostFilter !== "all",
    adminFilter !== "all",
    rushFilter !== "all",
    channelFilter !== "all",
    selectedPrefixes.length > 0,
  ].filter(Boolean).length;
  const resetFilters = () => {
    setWorkflowStatus("all");
    setFactoryCostFilter("all");
    setAdminFilter("all");
    setRushFilter("all");
    setChannelFilter("all");
    setSelectedPrefixes([]);
    setSearchTerm("");
  };

  // Reset paging when the filtered set changes.
  const filterKey = `${month}|${year}|${dateField}|${workflowStatus}|${factoryCostFilter}|${adminFilter}|${rushFilter}|${channelFilter}|${selectedPrefixes.join(",")}|${searchTerm}`;
  const [pagedKey, setPagedKey] = useState(filterKey);
  if (pagedKey !== filterKey) {
    setPagedKey(filterKey);
    setVisible(PAGE_SIZE);
  }

  const receiptCells = (row: ReportOrder) => {
    const receipt = receipts.get(row.id);
    return receiptsReady ? [fmt(receipt?.cash ?? 0), fmt(receipt?.transfer ?? 0), fmt(receipt?.unknown ?? 0)] : ["-", "-", "-"];
  };
  const filterSubtitle = `ວັນທີ: ${dateFieldLabel} | ໄລຍະ: ${periodLabel} | ລະຫັດ: ${prefixSummary} | ແອັດມິນ: ${adminFilter === "all" ? "ທັງໝົດ" : adminNames.get(adminFilter) || "-"} | ຊ່ອງທາງກຳໄລ: ${channelFilterLabel} | ຄົ້ນຫາ: ${searchTerm || "-"} | ງານດ່ວນ: ${rushFilter === "all" ? "ທັງໝົດ" : rushFilter === "rush" ? "ສະເພາະງານດ່ວນ" : "ສະເພາະງານປົກກະຕິ"}`;
  const documentSummary = () => [
    { label: "ຍອດຂາຍລວມ", value: summary.totalSales.toLocaleString() },
    { label: "ຕົ້ນທຶນໂຮງງານ", value: summary.totalCost.toLocaleString() },
    { label: "ກຳໄລລວມ", value: summary.totalProfit.toLocaleString() },
    { label: "ອັດຕາກຳໄລ", value: `${margin.toFixed(1)}%` },
    ...channelSummary,
    ...(receiptsReady ? [
      { label: "ຮັບເງິນສົດ", value: receivedTotals.cash.toLocaleString() },
      { label: "ຮັບເງິນໂອນ", value: receivedTotals.transfer.toLocaleString() },
      { label: "ຮັບແລ້ວ ບໍ່ລະບຸ", value: receivedTotals.unknown.toLocaleString() },
    ] : []),
    { label: "ຍອດຄ້າງຮັບ", value: summary.outstanding.toLocaleString() },
    { label: "ຈຳນວນເສື້ອລວມ", value: summary.totalShirts.toLocaleString() },
    { label: "ອໍເດີທັງໝົດ", value: summary.totalOrders.toLocaleString() },
  ];
  const documentHeaders = ["ວັນຮັບຮູ້ກຳໄລ", "ວັນທີສັ່ງ", "ລະຫັດອໍເດີ", "ແອັດມິນ", "ຊ່ອງທາງກຳໄລ", "ຈຳນວນ", "ຍອດຂາຍ", "ຕົ້ນທຶນ", "ກຳໄລ", ...(canSeeReceipts ? ["ເງິນສົດ", "ເງິນໂອນ", "ບໍ່ລະບຸ"] : []), "ຄ້າງຮັບ", "ສະຖານະ"];
  const documentRows = () => filteredRows.map((row) => [
    profitDateKey(row.profit_recognized_at) || "-",
    row.order_date,
    row.order_code,
    adminNames.get(row.admin_user_id || "") || "-",
    PROFIT_CHANNEL_LABELS[getProfitChannel(row, channels)],
    qtyOf(row).toLocaleString(),
    (Number(row.net_total) || 0).toLocaleString(),
    (Number(row.factory_cost) || 0).toLocaleString(),
    recognizedProfit(row, year, month).toLocaleString(),
    ...(canSeeReceipts ? receiptCells(row) : []),
    fmt(Math.max(0, Number(row.balance) || 0)),
    getWorkflowStatusLabel(getWorkflowStatus(row)),
  ]);

  const exportExcel = () => {
    const periodFileLabel = month === "ALL" ? `${year}-ALL` : `${year}-${String(month).padStart(2, "0")}`;
    const exportRows: Record<string, string | number>[] = filteredRows.map((row) => {
      const receipt = receipts.get(row.id);
      return {
        profit_recognized_date: profitDateKey(row.profit_recognized_at),
        shipment_completed_date: toDateOnly(row.shipment_completed_at),
        order_date: row.order_date,
        production_completed_date: toDateOnly(row.production_completed_at),
        order_code: row.order_code,
        factory_bill_code: row.factory_bill_code ?? "",
        admin_name: adminNames.get(row.admin_user_id || "") || "-",
        profit_channel: PROFIT_CHANNEL_LABELS[getProfitChannel(row, channels)],
        total_qty: qtyOf(row),
        net_total: Number(row.net_total) || 0,
        factory_cost: Number(row.factory_cost) || 0,
        profit: recognizedProfit(row, year, month),
        ...(canSeeReceipts ? {
          received_cash: receiptsReady ? receipt?.cash ?? 0 : "",
          received_transfer: receiptsReady ? receipt?.transfer ?? 0 : "",
          received_unknown: receiptsReady ? receipt?.unknown ?? 0 : "",
        } : {}),
        outstanding: Math.max(0, Number(row.balance) || 0),
        rush_status: row.factory_production_is_rush ? "ງານດ່ວນ" : "ງານປົກກະຕິ",
        workflow_status: getWorkflowStatusLabel(getWorkflowStatus(row)),
      };
    });

    exportRows.push({
      profit_recognized_date: periodLabel,
      shipment_completed_date: periodLabel,
      order_date: `date=${dateField}`,
      production_completed_date: `prefix=${prefixSummary}`,
      order_code: `admin=${adminFilter === "all" ? "ALL" : adminNames.get(adminFilter) || "-"}`,
      factory_bill_code: searchTerm || "-",
      admin_name: `status=${workflowStatus}`,
      profit_channel: channelFilterLabel,
      total_qty: summary.totalShirts,
      net_total: summary.totalSales,
      factory_cost: summary.totalCost,
      profit: summary.totalProfit,
      ...(canSeeReceipts ? {
        received_cash: receiptsReady ? receivedTotals.cash : "",
        received_transfer: receiptsReady ? receivedTotals.transfer : "",
        received_unknown: receiptsReady ? receivedTotals.unknown : "",
      } : {}),
      outstanding: summary.outstanding,
      rush_status: `rush=${rushFilter}`,
      workflow_status: `ລວມ ${summary.totalOrders} ອໍເດີ`,
    });

    const ws = XLSX.utils.json_to_sheet(exportRows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "sales_profit_report");
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(visibleChannels.map((channel) => ({
      profit_channel: PROFIT_CHANNEL_LABELS[channel],
      total_orders: summary.byChannel[channel].orders,
      profit: summary.byChannel[channel].profit,
    }))), "profit_channels");
    if (receiptsReady) {
      XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet([
        ...RECEIPT_METHODS.map((method) => ({ method: METHOD_LABELS[method], amount: receivedTotals[method] })),
        { method: "ຄ້າງຮັບ", amount: summary.outstanding },
      ]), "payment_methods");
    }
    XLSX.writeFile(wb, `sales-profit-${periodFileLabel}.xlsx`);
  };

  const handlePrint = () => {
    openReportPrintWindow({
      title: "ລາຍງານຍອດຂາຍ-ກຳໄລ",
      subtitle: filterSubtitle,
      summary: documentSummary(),
      headers: documentHeaders,
      rows: documentRows(),
    });
  };

  const handleExportPdf = async () => {
    setExportingPdf(true);
    try {
      await exportReportDocumentAsPdf({
        title: "ລາຍງານຍອດຂາຍ-ກຳໄລ",
        subtitle: filterSubtitle,
        summary: documentSummary(),
        headers: documentHeaders,
        rows: documentRows(),
      }, `sales-profit-${month === "ALL" ? `${year}-ALL` : `${year}-${String(month).padStart(2, "0")}`}.pdf`);
    } finally {
      setExportingPdf(false);
    }
  };

  const shownRows = filteredRows.slice(0, visible);
  const bestChannelProfit = Math.max(1, ...visibleChannels.map((channel) => Math.abs(summary.byChannel[channel].profit)));

  return (
    <div className="space-y-5 text-slate-900" ref={reportRef}>
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs font-black uppercase tracking-widest text-slate-400">ລາຍງານການເງິນ</p>
          <h1 className="mt-1 text-2xl font-black tracking-tight text-slate-900">ລາຍງານຍອດຂາຍ-ກຳໄລ</h1>
          <p className="mt-1 text-sm text-slate-500">
            {dateFieldLabel} · <b className="text-slate-700">{periodLabel}</b> · {loading ? "ກຳລັງໂຫຼດ…" : `${summary.totalOrders.toLocaleString("en-US")} ອໍເດີ`}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={handlePrint} disabled={filteredRows.length === 0} className={outlineButton}><Printer size={16} />ພິມ</button>
          <button type="button" onClick={handleExportPdf} disabled={filteredRows.length === 0 || exportingPdf} className={outlineButton}>
            {exportingPdf ? <LoaderCircle size={16} className="animate-spin" /> : <FileDown size={16} />}{exportingPdf ? "ກຳລັງສ້າງ PDF..." : "PDF"}
          </button>
          <button type="button" onClick={exportExcel} disabled={filteredRows.length === 0} className="inline-flex items-center gap-2 rounded-xl bg-slate-900 px-3.5 py-2 text-sm font-black text-white hover:bg-slate-800 disabled:opacity-40">
            <Download size={16} />Excel
          </button>
        </div>
      </header>

      {err && <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm font-bold text-rose-700">ຂໍ້ຜິດພາດ: {err}</div>}

      <section className={`${cardClass} p-4`} aria-label="ຕົວກອງ">
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-[1.4fr_0.8fr_0.7fr_1.6fr_auto]">
          <label>
            <span className={labelClass}>ນັບຕາມວັນທີ</span>
            <select aria-label="ວັນທີລາຍງານ" value={dateField} onChange={(e) => setDateField(e.target.value as ReportDateField)} className={controlClass}>
              {DATE_FIELD_OPTIONS.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}
            </select>
          </label>
          <label>
            <span className={labelClass}>ເດືອນ</span>
            <select aria-label="ເດືອນ" value={month} onChange={(e) => setMonth(e.target.value === "ALL" ? "ALL" : Number(e.target.value))} className={controlClass}>
              {buildMonthOptions().map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}
            </select>
          </label>
          <label>
            <span className={labelClass}>ປີ</span>
            <select aria-label="ປີ" value={year} onChange={(e) => setYear(Number(e.target.value))} className={controlClass}>
              {buildYearOptions().map((item) => <option key={item} value={item}>{item}</option>)}
            </select>
          </label>
          <label>
            <span className={labelClass}>ຄົ້ນຫາ</span>
            <span className="relative block">
              <Search size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
              <input value={searchTerm} onChange={(e) => setSearchTerm(e.target.value)} placeholder="ລະຫັດອໍເດີ, ບິນໂຮງງານ, ເບີໂທ" className={`${controlClass} pl-9`} />
            </span>
          </label>
          <div className="flex items-end gap-2">
            <button type="button" aria-expanded={showMoreFilters} onClick={() => setShowMoreFilters((open) => !open)}
              className={`${outlineButton} py-2.5 ${extraFilterCount ? "border-slate-900" : ""}`}>
              <SlidersHorizontal size={16} />ຕົວກອງເພີ່ມເຕີມ
              {extraFilterCount > 0 && <span className="rounded-full bg-slate-900 px-1.5 text-xs text-white">{extraFilterCount}</span>}
              <ChevronDown size={14} className={`transition ${showMoreFilters ? "rotate-180" : ""}`} />
            </button>
            {(extraFilterCount > 0 || searchTerm) && (
              <button type="button" onClick={resetFilters} className="inline-flex items-center gap-1 rounded-xl px-2 py-2.5 text-sm font-bold text-slate-500 hover:bg-slate-100" title="ລ້າງຕົວກອງ">
                <RotateCcw size={14} />ລ້າງ
              </button>
            )}
          </div>
        </div>

        {showMoreFilters && (
          <div className="mt-4 space-y-4 border-t border-slate-100 pt-4">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-5">
              <label>
                <span className={labelClass}>ສະຖານະ</span>
                <select value={workflowStatus} onChange={(e) => setWorkflowStatus(e.target.value as WorkflowStatusFilter)} className={controlClass}>
                  <option value="all">ສະຖານະທັງໝົດ</option>
                  <option value="in_progress">ກຳລັງຜະລິດ</option>
                  <option value="production_completed">ຜະລິດສຳເລັດ</option>
                  <option value="shipment_completed">ຈັດສົ່ງສຳເລັດ</option>
                  <option value="completed">ສຳເລັດແລ້ວ</option>
                </select>
              </label>
              <label>
                <span className={labelClass}>ຕົ້ນທຶນໂຮງງານ</span>
                <select value={factoryCostFilter} onChange={(e) => setFactoryCostFilter(e.target.value as FactoryCostFilter)} className={controlClass}>
                  <option value="all">ຕົ້ນທຶນໂຮງງານທັງໝົດ</option>
                  <option value="missing_cost">ຍັງບໍ່ມີຕົ້ນທຶນໂຮງງານ</option>
                  <option value="has_cost">ມີຕົ້ນທຶນໂຮງງານແລ້ວ</option>
                </select>
              </label>
              <label>
                <span className={labelClass}>ແອັດມິນ</span>
                <select value={adminFilter} onChange={(e) => setAdminFilter(e.target.value)} className={controlClass}>
                  <option value="all">ແອັດມິນທັງໝົດ</option>
                  {adminOptions.map((user) => <option key={user.id} value={user.id}>{user.full_name}</option>)}
                </select>
              </label>
              <label>
                <span className={labelClass}>ງານດ່ວນ</span>
                <select value={rushFilter} onChange={(e) => setRushFilter(e.target.value as "all" | "rush" | "normal")} className={controlClass}>
                  <option value="all">ງານດ່ວນທັງໝົດ</option>
                  <option value="rush">ສະເພາະງານດ່ວນ</option>
                  <option value="normal">ສະເພາະງານປົກກະຕິ</option>
                </select>
              </label>
              <label>
                <span className={labelClass}>ຊ່ອງທາງກຳໄລ</span>
                <select aria-label="ຊ່ອງທາງກຳໄລ" value={channelFilter} onChange={(e) => setChannelFilter(e.target.value as ProfitChannelFilter)} className={controlClass}>
                  <option value="all">ຊ່ອງທາງກຳໄລທັງໝົດ</option>
                  {PROFIT_CHANNELS.map((channel) => <option key={channel} value={channel}>{PROFIT_CHANNEL_LABELS[channel]}</option>)}
                </select>
              </label>
            </div>
            <div>
              <span className={labelClass}>ປະເພດລະຫັດ</span>
              <div className="flex flex-wrap gap-2">
                {(["ALL", ...prefixChipOptions] as PrefixFilter[]).map((prefix) => {
                  const active = prefix === "ALL" ? selectedPrefixes.length === 0 : selectedPrefixes.includes(prefix);
                  return (
                    <button key={prefix} type="button" aria-pressed={active}
                      onClick={() => (prefix === "ALL" ? setSelectedPrefixes([]) : setSelectedPrefixes((prev) => togglePrefix(prev, prefix)))}
                      className={`rounded-full border px-3 py-1.5 text-xs font-black transition ${active ? "border-slate-900 bg-slate-900 text-white" : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"}`}>
                      {prefix}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        )}
      </section>

      <section className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4" aria-label="ສະຫຼຸບ">
        <Kpi label="ຍອດຂາຍລວມ" value={fmt(summary.totalSales)} unit="ກີບ" loading={loading} />
        <Kpi label="ຕົ້ນທຶນໂຮງງານ" value={fmt(summary.totalCost)} unit="ກີບ" loading={loading}
          note={summary.missingCost > 0 ? `${summary.missingCost.toLocaleString("en-US")} ອໍເດີຍັງບໍ່ມີຕົ້ນທຶນ` : undefined} />
        <Kpi label="ກຳໄລລວມ" value={fmt(summary.totalProfit)} unit="ກີບ" loading={loading} tone={summary.totalProfit < 0 ? "negative" : "accent"}
          note={`ອັດຕາກຳໄລ ${margin.toFixed(1)}%`} />
        <Kpi label="ອໍເດີ · ເສື້ອ" value={summary.totalOrders.toLocaleString("en-US")} unit={`ອໍເດີ · ${summary.totalShirts.toLocaleString("en-US")} ໂຕ`} loading={loading} />
      </section>

      <div className={`grid grid-cols-1 gap-4 ${canSeeReceipts ? "lg:grid-cols-2" : ""}`}>
        {canSeeReceipts && <section className={`${cardClass} p-5`} aria-label="ການຮັບເງິນ">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2 className="font-black text-slate-900">ການຮັບເງິນຂອງອໍເດີເຫຼົ່ານີ້</h2>
              <p className="mt-0.5 text-xs text-slate-500">ເງິນທີ່ຮັບແລ້ວ (ມັດຈຳ + ຊຳລະ, ທຸກວັນທີ) ແຍກເປັນເງິນສົດ ແລະ ເງິນໂອນ</p>
            </div>
            {receiptsState.status === "loading" && <LoaderCircle size={18} className="animate-spin text-slate-400" />}
          </div>
          {receiptsState.status === "error" ? (
            <p className="mt-4 rounded-xl bg-slate-50 p-3 text-sm text-slate-600">ຍັງສະແດງເງິນສົດ/ເງິນໂອນບໍ່ໄດ້: {receiptsState.error}</p>
          ) : (
            <>
              <div className="mt-4 flex h-3 overflow-hidden rounded-full bg-slate-100" role="img"
                aria-label={RECEIPT_METHODS.map((method) => `${METHOD_LABELS[method]} ${fmt(receivedTotals[method])}`).join(", ")}>
                {receiptsReady && RECEIPT_METHODS.map((method) => (
                  <div key={method} className={METHOD_BAR[method].bar} style={{ width: `${pct(receivedTotals[method], receivedTotals.total)}%` }} />
                ))}
              </div>
              <dl className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
                {RECEIPT_METHODS.map((method) => {
                  const Icon = METHOD_BAR[method].icon;
                  return (
                    <div key={method}>
                      <dt className="flex items-center gap-1.5 text-xs font-bold text-slate-500"><span className={`h-2 w-2 rounded-full ${METHOD_BAR[method].dot}`} /><Icon size={13} />{METHOD_LABELS[method]}</dt>
                      <dd className="mt-1 text-lg font-black tabular-nums text-slate-900">{receiptsReady ? fmt(receivedTotals[method]) : "…"}</dd>
                      <dd className="text-xs text-slate-400">{receiptsReady ? `${pct(receivedTotals[method], receivedTotals.total).toFixed(0)}%` : ""}</dd>
                    </div>
                  );
                })}
                <div className="border-l border-slate-100 pl-3">
                  <dt className="text-xs font-bold text-slate-500">ຍອດຄ້າງຮັບ</dt>
                  <dd className={`mt-1 text-lg font-black tabular-nums ${summary.outstanding > 0 ? "text-rose-700" : "text-slate-900"}`}>{fmt(summary.outstanding)}</dd>
                </div>
              </dl>
              {receiptsReady && receivedTotals.unknown > 0 && (
                <p className="mt-3 text-xs text-slate-500">ບໍ່ລະບຸ = ລາຍການທີ່ຍັງບໍ່ໄດ້ບອກວ່າເປັນເງິນສົດ ຫຼື ເງິນໂອນ (ລະບຸໄດ້ໃນໜ້າ ຍອດເງິນສົດ-ເງິນໂອນ)</p>
              )}
            </>
          )}
        </section>}

        <section className={`${cardClass} p-5`} aria-label="ກຳໄລແຍກຕາມຊ່ອງທາງ">
          <h2 className="font-black text-slate-900">ກຳໄລແຍກຕາມຊ່ອງທາງ</h2>
          <p className="mt-0.5 text-xs text-slate-500">ກຳໄລອໍເດີຕາມໄລຍະຮັບຮູ້ກຳໄລ; COD ນັບຕາມວັນຮັບເງິນ. ອໍເດີທີ່ມີຫຼາຍການສົ່ງມອບໃຊ້ຊ່ອງທາງສົ່ງມອບລ່າສຸດ ແລະ ນັບກຳໄລຄັ້ງດຽວ.</p>
          <ul className="mt-4 space-y-3">
            {visibleChannels.map((channel) => {
              const item = summary.byChannel[channel];
              return (
                <li key={channel}>
                  <div className="flex items-baseline justify-between gap-3 text-sm">
                    <span className="font-bold text-slate-700">{PROFIT_CHANNEL_LABELS[channel]} <span className="text-xs font-normal text-slate-400">· {item.orders.toLocaleString("en-US")} ອໍເດີ</span></span>
                    <span className={`font-black tabular-nums ${item.profit < 0 ? "text-rose-700" : "text-slate-900"}`}>{fmt(item.profit)}</span>
                  </div>
                  <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-slate-100">
                    <div className={`h-full rounded-full ${item.profit < 0 ? "bg-rose-500" : "bg-indigo-500"}`} style={{ width: `${pct(Math.abs(item.profit), bestChannelProfit)}%` }} />
                  </div>
                </li>
              );
            })}
          </ul>
          {excludedCount > 0 && <p className="mt-4 text-xs font-bold text-slate-500">ອໍເດີທີ່ຍົກເວັ້ນກຳໄລໃນໄລຍະນີ້: {excludedCount} ລາຍການ (ບໍ່ລວມໃນຍອດ)</p>}
        </section>
      </div>

      <section className={`${cardClass} overflow-hidden`} aria-label="ຕາຕະລາງຜົນໄດ້ຮັບ">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-4 py-3">
          <h2 className="font-black text-slate-900">ລາຍການອໍເດີ <span className="font-bold text-slate-400">({filteredRows.length.toLocaleString("en-US")})</span></h2>
          {filteredRows.length > 0 && <span className="text-xs text-slate-500">ສະແດງ {shownRows.length.toLocaleString("en-US")} / {filteredRows.length.toLocaleString("en-US")}</span>}
        </div>
        <div className="max-h-[70vh] overflow-auto">
          <table className={`w-full text-sm ${canSeeReceipts ? "min-w-[1280px]" : "min-w-[1040px]"}`}>
            <thead className="sticky top-0 z-10 bg-slate-50 text-slate-600 shadow-[0_1px_0_rgb(226_232_240)]">
              <tr className="text-[11px] font-black uppercase tracking-wide">
                <th rowSpan={headerRows} className="px-3 py-2 text-left">ວັນຮັບຮູ້ກຳໄລ</th>
                <th rowSpan={headerRows} className="px-3 py-2 text-left">ວັນທີສັ່ງ</th>
                <th rowSpan={headerRows} className="px-3 py-2 text-left">ລະຫັດອໍເດີ</th>
                <th rowSpan={headerRows} className="px-3 py-2 text-left">ແອັດມິນ</th>
                <th rowSpan={headerRows} className="px-3 py-2 text-left">ຊ່ອງທາງ</th>
                <th rowSpan={headerRows} className="px-3 py-2 text-right">ຈຳນວນ</th>
                <th rowSpan={headerRows} className="px-3 py-2 text-right">ຍອດຂາຍ</th>
                <th rowSpan={headerRows} className="px-3 py-2 text-right">ຕົ້ນທຶນ</th>
                <th rowSpan={headerRows} className="px-3 py-2 text-right">ກຳໄລ</th>
                {canSeeReceipts && <th colSpan={3} className="border-x border-slate-200 px-3 pb-0 pt-2 text-center">ຮັບເງິນແລ້ວ</th>}
                <th rowSpan={headerRows} className="px-3 py-2 text-right">ຄ້າງຮັບ</th>
                <th rowSpan={headerRows} className="px-3 py-2 text-left">ສະຖານະ</th>
              </tr>
              {canSeeReceipts && <tr className="text-[11px] font-black uppercase tracking-wide">
                <th className="border-l border-slate-200 px-3 pb-2 pt-1 text-right text-amber-700">ເງິນສົດ</th>
                <th className="px-3 pb-2 pt-1 text-right text-sky-700">ເງິນໂອນ</th>
                <th className="border-r border-slate-200 px-3 pb-2 pt-1 text-right">ບໍ່ລະບຸ</th>
              </tr>}
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? (
                Array.from({ length: 6 }, (_, index) => (
                  <tr key={index}><td colSpan={columnCount} className="px-3 py-3"><div className="h-4 animate-pulse rounded bg-slate-100" /></td></tr>
                ))
              ) : filteredRows.length === 0 ? (
                <tr><td className="p-10 text-center font-bold text-slate-500" colSpan={columnCount}>ບໍ່ມີຂໍ້ມູນໃນໄລຍະນີ້</td></tr>
              ) : (
                shownRows.map((row) => {
                  const profit = recognizedProfit(row, year, month);
                  const status = getWorkflowStatus(row);
                  const [cash, transfer, unknown] = receiptCells(row);
                  const balance = Math.max(0, Number(row.balance) || 0);
                  return (
                    <tr key={row.id} className="hover:bg-slate-50/70">
                      <td className="whitespace-nowrap px-3 py-2.5 tabular-nums text-slate-700">{profitDateKey(row.profit_recognized_at) || "-"}</td>
                      <td className="whitespace-nowrap px-3 py-2.5 tabular-nums text-slate-700">{row.order_date}</td>
                      <td className="whitespace-nowrap px-3 py-2.5">
                        <span className="font-black text-slate-900">{row.order_code}</span>
                        {row.factory_production_is_rush && <span className="ml-1.5 inline-flex items-center gap-0.5 rounded-full bg-rose-50 px-1.5 py-0.5 text-[10px] font-black text-rose-700"><Zap size={10} />ດ່ວນ</span>}
                      </td>
                      <td className="px-3 py-2.5 text-slate-700">{adminNames.get(row.admin_user_id || "") || "-"}</td>
                      <td className="px-3 py-2.5 text-slate-700">{PROFIT_CHANNEL_LABELS[getProfitChannel(row, channels)]}</td>
                      <td className="px-3 py-2.5 text-right tabular-nums text-slate-700">{qtyOf(row).toLocaleString("en-US")}</td>
                      <td className="px-3 py-2.5 text-right tabular-nums text-slate-900">{fmt(Number(row.net_total) || 0)}</td>
                      <td className={`px-3 py-2.5 text-right tabular-nums ${Number(row.factory_cost) > 0 ? "text-slate-700" : "text-slate-300"}`}>{fmt(Number(row.factory_cost) || 0)}</td>
                      <td className={`px-3 py-2.5 text-right font-black tabular-nums ${profit < 0 ? "text-rose-700" : "text-indigo-700"}`}>{fmt(profit)}</td>
                      {canSeeReceipts && <>
                        <td className="border-l border-slate-100 px-3 py-2.5 text-right tabular-nums text-slate-700">{cash}</td>
                        <td className="px-3 py-2.5 text-right tabular-nums text-slate-700">{transfer}</td>
                        <td className="border-r border-slate-100 px-3 py-2.5 text-right tabular-nums text-slate-400">{unknown}</td>
                      </>}
                      <td className={`px-3 py-2.5 text-right tabular-nums ${balance > 0 ? "font-bold text-rose-700" : "text-slate-300"}`}>{fmt(balance)}</td>
                      <td className="px-3 py-2.5">
                        <span className={`inline-flex whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-bold ring-1 ring-inset ${STATUS_STYLES[status]}`}>{getWorkflowStatusLabel(status)}</span>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
            {!loading && filteredRows.length > 0 && (
              <tfoot className="sticky bottom-0 bg-slate-900 text-white">
                <tr className="font-black">
                  <td colSpan={5} className="px-3 py-3">ລວມ {summary.totalOrders.toLocaleString("en-US")} ອໍເດີ</td>
                  <td className="px-3 py-3 text-right tabular-nums">{summary.totalShirts.toLocaleString("en-US")}</td>
                  <td className="px-3 py-3 text-right tabular-nums">{fmt(summary.totalSales)}</td>
                  <td className="px-3 py-3 text-right tabular-nums">{fmt(summary.totalCost)}</td>
                  <td className="px-3 py-3 text-right tabular-nums">{fmt(summary.totalProfit)}</td>
                  {canSeeReceipts && <>
                    <td className="px-3 py-3 text-right tabular-nums">{receiptsReady ? fmt(receivedTotals.cash) : "-"}</td>
                    <td className="px-3 py-3 text-right tabular-nums">{receiptsReady ? fmt(receivedTotals.transfer) : "-"}</td>
                    <td className="px-3 py-3 text-right tabular-nums">{receiptsReady ? fmt(receivedTotals.unknown) : "-"}</td>
                  </>}
                  <td className="px-3 py-3 text-right tabular-nums">{fmt(summary.outstanding)}</td>
                  <td className="px-3 py-3" />
                </tr>
              </tfoot>
            )}
          </table>
        </div>
        {filteredRows.length > visible && (
          <div className="border-t border-slate-100 p-3 text-center">
            <button type="button" onClick={() => setVisible((count) => count + PAGE_SIZE)} className={outlineButton}>
              ສະແດງເພີ່ມ ({(filteredRows.length - visible).toLocaleString("en-US")} ລາຍການ)
            </button>
          </div>
        )}
      </section>
    </div>
  );
}

function Kpi({ label, value, unit, note, loading, tone = "default" }: {
  label: string;
  value: string;
  unit?: string;
  note?: string;
  loading?: boolean;
  tone?: "default" | "accent" | "negative";
}) {
  const valueClass = tone === "negative" ? "text-rose-700" : tone === "accent" ? "text-indigo-700" : "text-slate-900";
  return (
    <div className={`${cardClass} p-4`}>
      <p className="text-[11px] font-black uppercase tracking-wide text-slate-500">{label}</p>
      {loading ? (
        <div className="mt-2 h-8 w-2/3 animate-pulse rounded bg-slate-100" />
      ) : (
        <p className={`mt-1.5 text-2xl font-black tabular-nums tracking-tight ${valueClass}`}>{value}</p>
      )}
      <p className="mt-1 text-xs text-slate-500">{unit}{note && <> · <span className="font-bold">{note}</span></>}</p>
    </div>
  );
}
