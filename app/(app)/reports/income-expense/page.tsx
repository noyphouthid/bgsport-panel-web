"use client";

import { useEffect, useMemo, useState } from "react";
import toast from "react-hot-toast";
import * as XLSX from "xlsx";
import { Bar, BarChart, CartesianGrid, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { FileSpreadsheet, FileText, PencilLine, Plus, Printer, RefreshCw, Trash2, X } from "lucide-react";
import { buildPayrollExpenseRows, buildPaySlipExpenseRows, fetchPayrollExpenseRuns, fetchPaySlipExpenses } from "@/lib/payroll-expenses";
import { payrollHistoryMigration } from "@/lib/payroll-history";
import { fetchAllReportRows } from "@/lib/report-query";
import { countsTowardProfit, profitDateKey, profitRecognitionError } from "@/lib/profit-recognition";
import { supabase } from "@/lib/supabase";
import { Card, controlClass, Field, primaryClass, secondaryClass, Tag, tdClass, thClass } from "../../personnel/_components/ui";
import { clampPage, formatCompact, PAGE_SIZE, Pager } from "../customer-delivery/_components/ui";
import { formatMoney, Notice, ProfitStatement } from "../_components/profit-statement";
import { exportReportDocumentAsPdf, openReportPrintWindow } from "../_lib";
import { EntryDialog } from "./_entry-dialog";
import {
  buildExpenseGroups, buildTrend, createDefaultFormState, formatDateTime, getDayKey, getEntryTypeLabel, getPaymentMethodLabel,
  getPresetRange, getSourceLabel, matchesSearch, normalizeLedgerPaymentMethod, sumAmount, toDateTimeInputValue,
  type DatePreset, type EntryTypeFilter, type FormState, type LedgerRow, type ManualEntryRow, type OrderLite,
  type PaymentTransactionRow, type SourceFilter,
} from "./_ledger";

type ViewerRow = {
  id: string;
  full_name: string | null;
};

const PRESETS: ReadonlyArray<{ value: DatePreset; label: string }> = [
  { value: "today", label: "ມື້ນີ້" },
  { value: "7days", label: "7 ວັນ" },
  { value: "month", label: "ເດືອນນີ້" },
  { value: "lastMonth", label: "ເດືອນກ່ອນ" },
];
const INCOME_COLOR = "var(--color-emerald-500)";
const EXPENSE_COLOR = "var(--color-rose-500)";
const AXIS_TICK = { fontSize: 11, fill: "var(--app-sidebar-muted)" };
const SOURCE_TONES = { customer_payment: "green", payroll: "sky", manual: "amber" } as const;

const formatDay = (key: string) => key.split("-").reverse().join("/");
const formatAxis = (value: number) => (value < 0 ? `-${formatCompact(-value)}` : formatCompact(value));

export default function IncomeExpenseReportPage() {
  const [initialRange] = useState(() => getPresetRange("month"));
  const [rows, setRows] = useState<LedgerRow[]>([]);
  const [manualEntries, setManualEntries] = useState<ManualEntryRow[]>([]);
  const [orders, setOrders] = useState<OrderLite[]>([]);
  const [payrollRows, setPayrollRows] = useState<LedgerRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [ready, setReady] = useState(false);
  const [saving, setSaving] = useState(false);
  const [exportingPdf, setExportingPdf] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [ledgerWarning, setLedgerWarning] = useState<string | null>(null);
  const [manualLedgerReady, setManualLedgerReady] = useState(true);
  const [viewerUserId, setViewerUserId] = useState<string | null>(null);
  const [viewerName, setViewerName] = useState("");

  const [fromDate, setFromDate] = useState(initialRange.from);
  const [toDate, setToDate] = useState(initialRange.to);
  const [entryTypeFilter, setEntryTypeFilter] = useState<EntryTypeFilter>("all");
  const [sourceFilter, setSourceFilter] = useState<SourceFilter>("all");
  const [categoryFilter, setCategoryFilter] = useState("all");
  const [searchTerm, setSearchTerm] = useState("");
  const [requestedPage, setPage] = useState(0);
  const [form, setForm] = useState<FormState>(createDefaultFormState);

  const loadPage = async () => {
    setLoading(true);
    setErrorMessage(null);
    setLedgerWarning(null);

    const { data: sessionData } = await supabase.auth.getSession();
    const authUserId = sessionData.session?.user.id || null;

    const [paymentsResult, ordersResult, manualResult, payrollResult, paySlipResult, viewerResult] = await Promise.all([
      fetchAllReportRows<PaymentTransactionRow>((from, to) => supabase
        .from("payment_transactions")
        .select("id,order_id,amount,paid_at,note,created_at")
        .order("paid_at", { ascending: false }).order("id").range(from, to)),
      fetchAllReportRows<OrderLite>((from,to) => supabase
        .from("orders")
        .select("id,order_code,customer_phone,factory_bill_code,net_total,factory_cost,shipment_completed_at,profit_recognized_at,has_transport_cod,cod_pending_count,shipment_status,exclude_profit")
        .order("created_at", { ascending: false }).order("id").range(from,to)),
      fetchAllReportRows<ManualEntryRow>((from, to) => supabase
        .from("income_expense_entries")
        .select("id,entry_type,entry_date,category,title,amount,payment_method,reference_code,note,created_by_name,created_at,updated_at")
        .order("entry_date", { ascending: false }).order("id").range(from, to)),
      fetchPayrollExpenseRuns(supabase),
      fetchPaySlipExpenses(supabase, "browser"),
      authUserId
        ? supabase.from("users").select("id,full_name").eq("auth_user_id", authUserId).maybeSingle()
        : Promise.resolve({ data: null, error: null }),
    ]);

    if (paymentsResult.error) {
      setRows([]);
      setManualEntries([]);
      setOrders([]);
      setPayrollRows([]);
      setErrorMessage(paymentsResult.error.message);
      setReady(false);
      setLoading(false);
      return;
    }

    if (ordersResult.error) {
      setRows([]);
      setManualEntries([]);
      setOrders([]);
      setPayrollRows([]);
      setErrorMessage(profitRecognitionError(ordersResult.error));
      setReady(false);
      setLoading(false);
      return;
    }

    const warnings: string[] = [];
    const missingManualLedger =
      manualResult.error?.message.includes("Could not find the table") ||
      manualResult.error?.message.includes("relation \"public.income_expense_entries\" does not exist");

    if (manualResult.error && !missingManualLedger) {
      setRows([]);
      setManualEntries([]);
      setOrders([]);
      setPayrollRows([]);
      setErrorMessage(manualResult.error.message);
      setReady(false);
      setLoading(false);
      return;
    }

    if (missingManualLedger) {
      setManualLedgerReady(false);
      warnings.push("ຍັງບໍ່ພົບຕາຕະລາງ income_expense_entries ກະລຸນາລັນ migration 20260514_create_income_expense_entries.sql ກ່ອນ");
    } else {
      setManualLedgerReady(true);
    }

    const missingPayrollLedger =
      payrollResult.error?.message.includes("Could not find the table") ||
      payrollResult.error?.message.includes("relation \"public.payroll_runs\" does not exist") ||
      payrollResult.error?.message.includes("relation \"public.payroll_months\" does not exist");

    const payrollError = (missingPayrollLedger ? null : payrollResult.error) ?? paySlipResult.error;
    if (payrollError) {
      setRows([]);
      setManualEntries([]);
      setOrders([]);
      setPayrollRows([]);
      setErrorMessage(payrollError.message);
      setReady(false);
      setLoading(false);
      return;
    }

    if (missingPayrollLedger) {
      warnings.push(`ຍັງບໍ່ພົບປະຫວັດ payroll ກະລຸນາລັນ migration ${payrollHistoryMigration} ກ່ອນ. ລາຍຈ່າຍ payroll ຍັງບໍ່ຖືກລວມໃນລາຍງານນີ້`);
    }

    const ordersById = new Map(((ordersResult.data ?? []) as OrderLite[]).map((row) => [row.id, row]));
    const customerRows = ((paymentsResult.data ?? []) as PaymentTransactionRow[]).map((row) => {
      const order = ordersById.get(row.order_id);
      return {
        id: `customer-${row.id}`,
        entryType: "income" as const,
        source: "customer_payment" as const,
        occurredAt: row.paid_at,
        category: "ຮັບເງິນອໍເດີ",
        title: order?.order_code ? `ຮັບເງິນຈາກ ${order.order_code}` : "ຮັບເງິນລູກຄ້າ",
        amount: Number(row.amount) || 0,
        paymentMethod: "unknown" as const,
        referenceCode: order?.order_code || null,
        note: row.note,
        orderCode: order?.order_code || null,
        customerPhone: order?.customer_phone || null,
        factoryBillCode: order?.factory_bill_code || null,
        createdByName: null,
        isManual: false,
      } satisfies LedgerRow;
    });

    const manualRows: LedgerRow[] = (manualResult.data ?? []).map((row) => ({
          id: `manual-${row.id}`,
          entryType: row.entry_type,
          source: "manual" as const,
          occurredAt: row.entry_date,
          category: row.category,
          title: row.title,
          amount: Number(row.amount) || 0,
          paymentMethod: normalizeLedgerPaymentMethod(row.payment_method),
          referenceCode: row.reference_code,
          note: row.note,
          orderCode: null,
          customerPhone: null,
          factoryBillCode: null,
          createdByName: row.created_by_name,
          isManual: true,
        }));

    setRows(
      [...customerRows, ...manualRows].sort((a, b) => {
        if (a.occurredAt === b.occurredAt) return a.id.localeCompare(b.id);
        return b.occurredAt.localeCompare(a.occurredAt);
      })
    );
    setOrders((ordersResult.data ?? []) as OrderLite[]);

    setManualEntries(manualResult.data ?? []);
    setViewerUserId(viewerResult.data?.id ? String((viewerResult.data as ViewerRow).id) : null);
    setViewerName(String((viewerResult.data as ViewerRow | null)?.full_name || ""));
    setPayrollRows([...buildPayrollExpenseRows(payrollResult.data ?? []), ...buildPaySlipExpenseRows(paySlipResult.data ?? [])]);
    setLedgerWarning(warnings.length > 0 ? warnings.join(" • ") : null);
    setReady(true);
    setLoading(false);
  };

  useEffect(() => {
    const timer = setTimeout(() => {
      void loadPage();
    }, 0);
    return () => clearTimeout(timer);
     
  }, []);

  const ledgerRows = useMemo(() => {
    return [...rows, ...payrollRows].sort((a, b) => {
      if (a.occurredAt === b.occurredAt) return a.id.localeCompare(b.id);
      return b.occurredAt.localeCompare(a.occurredAt);
    });
  }, [payrollRows, rows]);

  const periodRows = useMemo(() => ledgerRows.filter((row) => {
    const dayKey = getDayKey(row.occurredAt);
    return (!fromDate || dayKey >= fromDate) && (!toDate || dayKey <= toDate);
  }), [ledgerRows, fromDate, toDate]);

  const categoryOptions = useMemo(() => {
    return [...new Set(ledgerRows.map((row) => row.category).filter(Boolean))].sort((a, b) => a.localeCompare(b));
  }, [ledgerRows]);

  // These filters narrow the ledger only; the profit figures always cover the whole period.
  const filteredRows = useMemo(() => periodRows.filter((row) =>
    (entryTypeFilter === "all" || row.entryType === entryTypeFilter) &&
    (sourceFilter === "all" || row.source === sourceFilter) &&
    (categoryFilter === "all" || row.category === categoryFilter) &&
    matchesSearch(row, searchTerm)
  ), [periodRows, entryTypeFilter, sourceFilter, categoryFilter, searchTerm]);

  const summary = useMemo(() => {
    const recognized = orders.filter((order) => {
      if (!order.profit_recognized_at || !countsTowardProfit(order)) return false;
      const dayKey = profitDateKey(order.profit_recognized_at);
      return (!fromDate || dayKey >= fromDate) && (!toDate || dayKey <= toDate);
    });
    const deliveredProfit = recognized.reduce((sum, order) => sum + ((Number(order.net_total) || 0) - (Number(order.factory_cost) || 0)), 0);
    const totalExpense = sumAmount(periodRows, (row) => row.entryType === "expense");
    const customerIncome = sumAmount(periodRows, (row) => row.source === "customer_payment");
    const manualIncome = sumAmount(periodRows, (row) => row.source === "manual" && row.entryType === "income");
    return {
      deliveredProfit,
      recognizedOrders: recognized.length,
      totalExpense,
      actualProfit: deliveredProfit - totalExpense,
      customerIncome,
      manualIncome,
      totalIncome: customerIncome + manualIncome,
    };
  }, [fromDate, orders, periodRows, toDate]);

  const trend = useMemo(() => buildTrend(periodRows, fromDate, toDate), [periodRows, fromDate, toDate]);
  const expenseGroups = useMemo(() => buildExpenseGroups(periodRows), [periodRows]);
  const filteredIncome = sumAmount(filteredRows, (row) => row.entryType === "income");
  const filteredExpense = sumAmount(filteredRows, (row) => row.entryType === "expense");
  const page = clampPage(requestedPage, filteredRows.length);
  const manualById = useMemo(() => new Map(manualEntries.map((entry) => [`manual-${entry.id}`, entry])), [manualEntries]);
  const hasFilters = entryTypeFilter !== "all" || sourceFilter !== "all" || categoryFilter !== "all" || Boolean(searchTerm);
  const periodLabel = `${fromDate ? formatDay(fromDate) : "..."} – ${toDate ? formatDay(toDate) : "..."}`;

  const reportDocument = {
    title: "ບັນຊີລາຍຮັບ-ລາຍຈ່າຍ",
    subtitle: [
      `ໄລຍະ: ${periodLabel}`,
      entryTypeFilter !== "all" && `ປະເພດ: ${getEntryTypeLabel(entryTypeFilter)}`,
      sourceFilter !== "all" && `ແຫຼ່ງທີ່ມາ: ${getSourceLabel(sourceFilter)}`,
      categoryFilter !== "all" && `ໝວດໝູ່: ${categoryFilter}`,
      searchTerm && `ຄົ້ນຫາ: ${searchTerm}`,
    ].filter(Boolean).join(" | "),
    summary: [
      { label: "ກຳໄລຈາກອໍເດີ", value: formatMoney(summary.deliveredProfit) },
      { label: "ລາຍຈ່າຍລວມ", value: formatMoney(summary.totalExpense) },
      { label: "ກຳໄລຈິງ", value: formatMoney(summary.actualProfit) },
      { label: "ເງິນຮັບເຂົ້າ", value: formatMoney(summary.totalIncome) },
    ],
    headers: ["ວັນທີ", "ປະເພດ", "ແຫຼ່ງທີ່ມາ", "ໝວດໝູ່", "ລາຍການ", "ອ້າງອີງ", "ຈຳນວນເງິນ"],
    rows: filteredRows.map((row) => [
      formatDateTime(row.occurredAt),
      getEntryTypeLabel(row.entryType),
      getSourceLabel(row.source),
      row.category,
      row.title,
      row.referenceCode || row.orderCode || "-",
      formatMoney(row.amount),
    ]),
  };

  const resetForm = () => {
    setEditingId(null);
    setForm(createDefaultFormState());
  };

  const openNewEntry = () => {
    // Keep a half-typed new entry if the dialog was closed by accident.
    if (editingId || !(form.category || form.title || form.amount)) resetForm();
    setFormOpen(true);
  };

  const clearFilters = () => {
    setEntryTypeFilter("all");
    setSourceFilter("all");
    setCategoryFilter("all");
    setSearchTerm("");
    setPage(0);
  };

  const handleExportExcel = () => {
    const exportRows = filteredRows.map((row) => ({
      date_time: formatDateTime(row.occurredAt),
      type: getEntryTypeLabel(row.entryType),
      source: getSourceLabel(row.source),
      category: row.category,
      title: row.title,
      amount: row.amount,
      payment_method: getPaymentMethodLabel(row.paymentMethod),
      reference_code: row.referenceCode || "",
      order_code: row.orderCode || "",
      factory_bill_code: row.factoryBillCode || "",
      customer_phone: row.customerPhone || "",
      note: row.note || "",
      created_by: row.createdByName || "",
    }));

    exportRows.push({
      date_time: `${fromDate || "-"} -> ${toDate || "-"}`,
      type: "ສະຫຼຸບ",
      source: sourceFilter === "all" ? "ທັງໝົດ" : getSourceLabel(sourceFilter),
      category: categoryFilter === "all" ? "ທຸກໝວດ" : categoryFilter,
      title: `ລາຍການ ${filteredRows.length}`,
      amount: summary.actualProfit,
      payment_method: entryTypeFilter === "all" ? "ລາຍຮັບ-ລາຍຈ່າຍ" : getEntryTypeLabel(entryTypeFilter),
      reference_code: "",
      order_code: "",
      factory_bill_code: "",
      customer_phone: "",
      note: `ກຳໄລຕັ້ງຕົ້ນ ${summary.deliveredProfit} / ລາຍຈ່າຍ ${summary.totalExpense}`,
      created_by: "",
    });

    const worksheet = XLSX.utils.json_to_sheet(exportRows);
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, worksheet, "income_expense");
    XLSX.writeFile(workbook, `income-expense-${fromDate || "all"}-${toDate || "all"}.xlsx`);
  };

  const handlePrint = () => {
    if (!openReportPrintWindow(reportDocument)) toast.error("ບໍ່ສາມາດເປີດໜ້າພິມໄດ້");
  };

  const handleExportPdf = async () => {
    setExportingPdf(true);
    try {
      await exportReportDocumentAsPdf(
        reportDocument,
        `income-expense-${fromDate || "all"}-${toDate || "all"}.pdf`
      );
    } finally {
      setExportingPdf(false);
    }
  };

  const handleSubmit = async () => {
    if (!manualLedgerReady) {
      toast.error("ຍັງບໍ່ພ້ອມໃຊ້ງານຕາຕະລາງບັນທຶກເພີ່ມເອງ");
      return;
    }

    const category = form.category.trim();
    const title = form.title.trim();
    const amount = Number(form.amount);

    if (!category) {
      toast.error("ກະລຸນາໃສ່ໝວດໝູ່");
      return;
    }
    if (!title) {
      toast.error("ກະລຸນາໃສ່ຫົວຂໍ້ລາຍການ");
      return;
    }
    if (!Number.isFinite(amount) || amount <= 0) {
      toast.error("ຈຳນວນເງິນຕ້ອງຫຼາຍກວ່າ 0");
      return;
    }

    if (!form.entryDate) {
      toast.error("ກະລຸນາໃສ່ວັນທີ");
      return;
    }

    setSaving(true);
    const payload = {
      entry_type: form.entryType,
      entry_date: new Date(form.entryDate).toISOString(),
      category,
      title,
      amount,
      payment_method: form.paymentMethod,
      reference_code: form.referenceCode.trim() || null,
      note: form.note.trim() || null,
      created_by_user_id: viewerUserId,
      created_by_name: viewerName || null,
      updated_at: new Date().toISOString(),
    };

    const query = editingId
      ? supabase.from("income_expense_entries").update(payload).eq("id", editingId)
      : supabase.from("income_expense_entries").insert(payload);
    const { error } = await query;
    setSaving(false);

    if (error) {
      toast.error(error.message);
      return;
    }

    toast.success(editingId ? "ອັບເດດລາຍການສຳເລັດ" : "ບັນທຶກລາຍການສຳເລັດ");
    resetForm();
    setFormOpen(false);
    await loadPage();
  };

  const handleEdit = (entry: ManualEntryRow) => {
    setEditingId(entry.id);
    setForm({
      entryType: entry.entry_type,
      entryDate: toDateTimeInputValue(new Date(entry.entry_date)),
      category: entry.category,
      title: entry.title,
      amount: String(Number(entry.amount) || ""),
      paymentMethod: entry.payment_method || "cash",
      referenceCode: entry.reference_code || "",
      note: entry.note || "",
    });
    setFormOpen(true);
  };

  const handleDelete = async (entry: ManualEntryRow) => {
    if (!window.confirm(`ຢືນຢັນລົບລາຍການ "${entry.title}" ຫຼື ບໍ່?`)) return;

    setDeletingId(entry.id);
    const { error } = await supabase.from("income_expense_entries").delete().eq("id", entry.id);
    setDeletingId(null);

    if (error) {
      toast.error(error.message);
      return;
    }

    toast.success("ລົບລາຍການແລ້ວ");
    if (editingId === entry.id) resetForm();
    await loadPage();
  };

  return (
    <div className="space-y-5 text-[var(--theme-foreground)]">
      <header className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold">ບັນຊີລາຍຮັບ-ລາຍຈ່າຍ</h1>
          <p className="mt-1 text-sm text-slate-500">ກຳໄລຈິງຂອງຮ້ານ ຫຼັງຫັກລາຍຈ່າຍພາຍໃນ</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={() => void loadPage()} disabled={loading} className={secondaryClass}><RefreshCw size={16} className={loading ? "motion-safe:animate-spin" : ""} />ໂຫຼດຄືນ</button>
          <button type="button" onClick={handlePrint} disabled={!ready || !filteredRows.length} className={secondaryClass}><Printer size={16} />ພິມ</button>
          <button type="button" onClick={() => void handleExportPdf()} disabled={!ready || exportingPdf || !filteredRows.length} className={secondaryClass}><FileText size={16} />{exportingPdf ? "ກຳລັງສ້າງ..." : "PDF"}</button>
          <button type="button" onClick={handleExportExcel} disabled={!ready} className={secondaryClass}><FileSpreadsheet size={16} />Excel</button>
          <button type="button" onClick={openNewEntry} disabled={!ready || !manualLedgerReady} className={primaryClass}><Plus size={16} />ເພີ່ມລາຍການ</button>
        </div>
      </header>

      <div className="flex flex-wrap items-end gap-3">
        <div role="group" aria-label="ໄລຍະເວລາ" className="inline-flex overflow-hidden rounded-xl border border-[var(--theme-border)] bg-[var(--theme-surface-strong)] text-sm">
          {PRESETS.map((preset) => {
            const range = getPresetRange(preset.value);
            const active = range.from === fromDate && range.to === toDate;
            return (
              <button key={preset.value} type="button" aria-pressed={active} onClick={() => { setFromDate(range.from); setToDate(range.to); setPage(0); }}
                className={`min-h-[42px] whitespace-nowrap px-3 font-bold sm:px-4 ${active ? "bg-emerald-600 text-white" : "hover:bg-slate-100"}`}>{preset.label}</button>
            );
          })}
        </div>
        <div className="grid w-full grid-cols-2 gap-3 sm:w-auto">
          <Field label="ຈາກວັນທີ"><input type="date" value={fromDate} onChange={(event) => { setFromDate(event.target.value); setPage(0); }} className={controlClass} /></Field>
          <Field label="ຫາວັນທີ"><input type="date" value={toDate} onChange={(event) => { setToDate(event.target.value); setPage(0); }} className={controlClass} /></Field>
        </div>
      </div>

      {errorMessage ? <Notice tone="error">{errorMessage}</Notice> : null}
      {ledgerWarning ? <Notice tone="warning">{ledgerWarning}</Notice> : null}
      {fromDate && toDate && fromDate > toDate ? <Notice tone="warning">ວັນທີເລີ່ມຕົ້ນຢູ່ຫຼັງວັນທີສິ້ນສຸດ ກະລຸນາເລືອກໃໝ່</Notice> : null}
      {loading && !ready ? <p role="status" className="py-16 text-center text-sm text-slate-500">ກຳລັງໂຫຼດ…</p> : null}

      {ready ? (
        <>
          <ProfitStatement
            title="ສະຫຼຸບກຳໄລ"
            terms={[
              { label: "ກຳໄລຈາກອໍເດີ", value: summary.deliveredProfit, note: `${summary.recognizedOrders.toLocaleString("en-US")} ອໍເດີທີ່ຮັບຮູ້ກຳໄລໃນໄລຍະນີ້` },
              { label: "ລາຍຈ່າຍລວມ", value: summary.totalExpense, note: "ລາຍຈ່າຍພາຍໃນຮ້ານ ລວມເງິນເດືອນ" },
            ]}
            result={{ label: "ກຳໄລຈິງ", value: summary.actualProfit, note: periodLabel }}
            stats={[
              { label: "ເງິນຮັບເຂົ້າທັງໝົດ", value: formatMoney(summary.totalIncome) },
              { label: "ຮັບຈາກລູກຄ້າ", value: formatMoney(summary.customerIncome) },
              { label: "ລາຍຮັບອື່ນໆ", value: formatMoney(summary.manualIncome) },
              { label: "ລາຍການທຸລະກຳ", value: periodRows.length.toLocaleString("en-US") },
            ]}
            footnote="ເງິນຮັບເຂົ້າສະແດງໄວ້ເປັນຂໍ້ມູນ ບໍ່ໄດ້ບວກເຂົ້າກຳໄລ. ຕົ້ນທຶນໂຮງງານຫັກໃນກຳໄລຈາກອໍເດີແລ້ວ. ອໍເດີ COD ນັບເມື່ອຮັບເງິນຄົບ, ເງິນເດືອນນັບຕາມວັນທີຈ່າຍ."
          />

          <div className="grid gap-5 xl:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
            <Card title={trend.unit === "day" ? "ເງິນເຂົ້າ-ອອກລາຍວັນ" : "ເງິນເຂົ້າ-ອອກລາຍເດືອນ"} right={
              <div className="flex gap-4 text-xs text-slate-600">
                <span className="inline-flex items-center gap-1.5"><span aria-hidden="true" className="h-2.5 w-2.5 rounded-sm" style={{ backgroundColor: INCOME_COLOR }} />ລາຍຮັບ</span>
                <span className="inline-flex items-center gap-1.5"><span aria-hidden="true" className="h-2.5 w-2.5 rounded-sm" style={{ backgroundColor: EXPENSE_COLOR }} />ລາຍຈ່າຍ</span>
              </div>
            }>
              {periodRows.length ? (
                <div className="h-72">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={trend.points} stackOffset="sign" margin={{ top: 8, right: 4, left: 0, bottom: 0 }}>
                      <CartesianGrid vertical={false} stroke="var(--border)" />
                      <XAxis dataKey="key" tickLine={false} axisLine={false} tick={AXIS_TICK} minTickGap={16}
                        tickFormatter={(key: string) => (trend.unit === "day" ? `${key.slice(8)}/${key.slice(5, 7)}` : `${key.slice(5)}/${key.slice(0, 4)}`)} />
                      <YAxis width={68} tickLine={false} axisLine={false} tick={AXIS_TICK} tickFormatter={formatAxis} />
                      <ReferenceLine y={0} stroke="var(--border-strong)" />
                      <Tooltip cursor={{ fill: "var(--border)" }} content={({ active, payload }) => {
                        const point = payload?.[0]?.payload as (typeof trend.points)[number] | undefined;
                        if (!active || !point) return null;
                        return (
                          <div className="rounded-lg border border-slate-200 bg-white p-3 text-xs text-slate-700 shadow-lg">
                            <div className="font-bold text-slate-900">{formatDay(point.key)}</div>
                            <div className="mt-1">ລາຍຮັບ: <b>{formatMoney(point.income)}</b></div>
                            <div>ລາຍຈ່າຍ: <b>{formatMoney(Math.abs(point.expense))}</b></div>
                          </div>
                        );
                      }} />
                      <Bar dataKey="income" stackId="money" fill={INCOME_COLOR} radius={[4, 4, 0, 0]} maxBarSize={24} isAnimationActive={false} />
                      <Bar dataKey="expense" stackId="money" fill={EXPENSE_COLOR} radius={[4, 4, 0, 0]} maxBarSize={24} isAnimationActive={false} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              ) : <p className="py-24 text-center text-sm text-slate-500">ບໍ່ມີລາຍການໃນໄລຍະນີ້</p>}
            </Card>

            <Card title="ລາຍຈ່າຍຕາມໝວດ" right={<span className="text-sm font-bold tabular-nums">{formatMoney(summary.totalExpense)}</span>}>
              <ul className="space-y-5">
                {expenseGroups.map((group) => {
                  const share = summary.totalExpense ? (group.amount / summary.totalExpense) * 100 : 0;
                  return (
                    <li key={group.key}>
                      <div className="flex items-baseline justify-between gap-3 text-sm">
                        <span className="font-semibold">{group.label}</span>
                        <span className="shrink-0 font-bold tabular-nums">{formatMoney(group.amount)}<span className="ml-2 inline-block w-9 text-right text-xs font-normal text-slate-500">{Math.round(share)}%</span></span>
                      </div>
                      <div aria-hidden="true" className="mt-1.5 h-2 overflow-hidden rounded-full bg-slate-100"><div className="h-full rounded-full" style={{ width: `${share}%`, backgroundColor: EXPENSE_COLOR }} /></div>
                      {group.items.length && !(group.items.length === 1 && group.items[0].name === group.label) ? (
                        <p className="mt-1.5 text-xs text-slate-500">
                          {group.items.slice(0, 3).map((item) => `${item.name} ${formatCompact(item.amount)}`).join(" • ")}
                          {group.items.length > 3 ? ` • ອີກ ${group.items.length - 3} ໝວດ` : ""}
                        </p>
                      ) : null}
                    </li>
                  );
                })}
              </ul>
            </Card>
          </div>

          <Card title="ລາຍການທຸລະກຳ" right={<span className="text-sm text-slate-500">{filteredRows.length.toLocaleString("en-US")} ລາຍການ</span>}>
            <div className="-m-5">
              <div className="grid gap-3 p-5 sm:grid-cols-2 xl:grid-cols-[minmax(0,1.6fr)_repeat(3,minmax(0,1fr))_auto] xl:items-end">
                <Field label="ຄົ້ນຫາ"><input type="search" value={searchTerm} onChange={(event) => { setSearchTerm(event.target.value); setPage(0); }} placeholder="ລາຍການ, ລະຫັດອໍເດີ, ເບີໂທ, ໝາຍເຫດ" className={controlClass} /></Field>
                <Field label="ປະເພດ">
                  <select value={entryTypeFilter} onChange={(event) => { setEntryTypeFilter(event.target.value as EntryTypeFilter); setPage(0); }} className={controlClass}>
                    <option value="all">ທັງໝົດ</option><option value="income">ລາຍຮັບ</option><option value="expense">ລາຍຈ່າຍ</option>
                  </select>
                </Field>
                <Field label="ແຫຼ່ງທີ່ມາ">
                  <select value={sourceFilter} onChange={(event) => { setSourceFilter(event.target.value as SourceFilter); setPage(0); }} className={controlClass}>
                    <option value="all">ທັງໝົດ</option><option value="customer_payment">ຮັບເງິນລູກຄ້າ</option><option value="payroll">ເງິນເດືອນພະນັກງານ</option><option value="manual">ບັນທຶກເພີ່ມເອງ</option>
                  </select>
                </Field>
                <Field label="ໝວດໝູ່">
                  <select value={categoryFilter} onChange={(event) => { setCategoryFilter(event.target.value); setPage(0); }} className={controlClass}>
                    <option value="all">ທຸກໝວດ</option>
                    {categoryOptions.map((category) => <option key={category} value={category}>{category}</option>)}
                  </select>
                </Field>
                <button type="button" onClick={clearFilters} disabled={!hasFilters} className={secondaryClass}><X size={16} />ລ້າງ</button>
              </div>

              <div className="relative overflow-x-auto">
                <table className="w-full min-w-[860px] text-sm">
                  <thead className="bg-slate-50 text-slate-500">
                    <tr>
                      {["ວັນທີ", "ລາຍການ", "ແຫຼ່ງທີ່ມາ", "ອ້າງອີງ"].map((header) => <th key={header} scope="col" className={thClass}>{header}</th>)}
                      <th scope="col" className={`${thClass} !text-right`}>ຈຳນວນເງິນ</th>
                      <th scope="col" className={thClass}><span className="sr-only">ຈັດການ</span></th>
                    </tr>
                  </thead>
                  <tbody>
                    {!filteredRows.length ? <tr><td colSpan={6} className="px-4 py-12 text-center text-slate-500">ບໍ່ພົບລາຍການຕາມເງື່ອນໄຂທີ່ເລືອກ</td></tr> : null}
                    {filteredRows.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE).map((row) => {
                      const [date, time] = formatDateTime(row.occurredAt).split(" ");
                      const entry = manualById.get(row.id);
                      const reference = row.referenceCode || row.orderCode;
                      return (
                        <tr key={row.id} className="border-t border-[var(--theme-border)] align-top hover:bg-slate-50">
                          <td className={`${tdClass} whitespace-nowrap tabular-nums`}>{date}{row.source !== "payroll" && time ? <div className="text-xs text-slate-500">{time}</div> : null}</td>
                          <td className={tdClass}>
                            <div className="font-semibold">{row.title}</div>
                            <div className="text-xs text-slate-500">{row.category}{row.note ? ` • ${row.note}` : ""}</div>
                          </td>
                          <td className={tdClass}><Tag tone={SOURCE_TONES[row.source]}>{getSourceLabel(row.source)}</Tag></td>
                          <td className={tdClass}>
                            <div>{reference || "-"}</div>
                            {row.factoryBillCode ? <div className="text-xs text-slate-500">ບິນໂຮງງານ {row.factoryBillCode}</div> : null}
                            {row.paymentMethod !== "unknown" ? <div className="text-xs text-slate-500">{getPaymentMethodLabel(row.paymentMethod)}</div> : null}
                          </td>
                          <td className={`${tdClass} whitespace-nowrap text-right font-bold tabular-nums ${row.entryType === "income" ? "text-emerald-700" : "text-rose-700"}`}>
                            {row.entryType === "income" ? "+" : "−"}{formatMoney(row.amount)}
                          </td>
                          <td className={`${tdClass} whitespace-nowrap text-right`}>
                            {entry ? (
                              <div className="flex justify-end gap-1">
                                <button type="button" aria-label={`ແກ້ໄຂ ${entry.title}`} title="ແກ້ໄຂ" onClick={() => handleEdit(entry)} className="rounded-lg p-2 text-slate-600 hover:bg-slate-100"><PencilLine size={16} /></button>
                                <button type="button" aria-label={`ລົບ ${entry.title}`} title="ລົບ" onClick={() => void handleDelete(entry)} disabled={deletingId === entry.id} className="rounded-lg p-2 text-rose-600 hover:bg-rose-50 disabled:opacity-50"><Trash2 size={16} /></button>
                              </div>
                            ) : null}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              {filteredRows.length ? (
                <div className="flex flex-wrap justify-end gap-x-6 gap-y-1 border-t border-[var(--theme-border)] bg-slate-50 px-4 py-3 text-sm">
                  <span>ລວມລາຍຮັບ <b className="tabular-nums text-emerald-700">{formatMoney(filteredIncome)}</b></span>
                  <span>ລວມລາຍຈ່າຍ <b className="tabular-nums text-rose-700">{formatMoney(filteredExpense)}</b></span>
                </div>
              ) : null}
              <Pager page={page} total={filteredRows.length} onChange={setPage} />
            </div>
          </Card>
        </>
      ) : null}

      {formOpen ? (
        <EntryDialog form={form} onChange={setForm} editing={Boolean(editingId)} saving={saving} onSubmit={() => void handleSubmit()} onClose={() => { if (!saving) setFormOpen(false); }} />
      ) : null}
    </div>
  );
}
