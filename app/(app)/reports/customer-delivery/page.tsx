"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import * as XLSX from "xlsx";
import { ChartColumn, Download, FileDown, MapPinned, Printer, SlidersHorizontal, Truck, Users, X } from "lucide-react";
import { getShipmentPaymentParts } from "@/lib/shipment-payment";
import { getPaymentMethodsLabel } from "@/lib/shipped-order-report";
import { supabase } from "@/lib/supabase";
import { fetchAllReportRows, fetchReportRowsByIds } from "@/lib/report-query";
import { buildDeliveryMarketingSummary, getDeliveryMarketLocation, UNKNOWN_LOCATION } from "@/lib/customer-delivery-marketing";
import { buildCustomerProvinceMap } from "@/lib/customer-province-map";
import { addDays, buildCustomerProfiles, daysBetween, getCustomerContact, getDeliveredOrders, toLocalDate, type CustomerSegment } from "@/lib/customer-segments";
import { buildOrderWorkCategoryFilterOptions, getOrderWorkCategoryLabel, isMissingWorkCategoryError, normalizeOrderWorkCategory, type OrderWorkCategory } from "@/lib/order-work-category";
import { AreaPanel, getDistrictLabel } from "./_components/area-panel";
import { CustomersPanel, type CustomerScope } from "./_components/customers-panel";
import { OverviewPanel } from "./_components/overview-panel";
import { Card, EmptyState, PAGE_SIZE, Pager, clampPage } from "./_components/ui";
import { authenticatedFetch } from "@/lib/authenticated-fetch";
import { correctionCodes, resolveDeliveryLocation, type LocationCorrection } from "@/lib/delivery-locations";
import type { AppRole } from "@/lib/access-control";
import {
  SHIPMENT_DELIVERY_METHOD_LABELS,
  SHIPMENT_DELIVERY_STATUS_LABELS,
  SHIPMENT_DELIVERY_STATUS_STYLES,
  type ShipmentDeliveryMethod,
  type ShipmentDeliveryRequestRow,
  type ShipmentDeliveryStatus,
} from "@/lib/shipment-delivery-requests";
import { exportReportDocumentAsPdf, openReportPrintWindow } from "../_lib";

type OrderRow = {
  id: string;
  order_code: string;
  factory_bill_code: string | null;
  customer_phone: string | null;
  customer_whatsapp: string | null;
  admin_user_id: string | null;
  order_date: string | null;
  work_category?: OrderWorkCategory | null;
  short_qty: number;
  long_qty: number;
  free_qty: number;
  net_total: number;
};

type UserRow = {
  id: string;
  full_name: string;
  role: AppRole;
};

type StatusFilter = ShipmentDeliveryStatus | "all";
type MethodFilter = ShipmentDeliveryMethod | "all";
type PaymentFilter = "all" | "settled" | "partial" | "unpaid";

type ReportRow = ShipmentDeliveryRequestRow & {
  order_code: string;
  factory_bill_code: string | null;
  customer_phone: string | null;
  customer_whatsapp: string | null;
  admin_user_id: string | null;
  requested_by_name: string;
  admin_name: string;
  receiver_summary: string;
  transporter_summary: string;
  order_date: string | null;
  work_category: OrderWorkCategory | null;
  market_province: string;
  market_district: string;
  is_store_pickup: boolean;
  shirt_quantity: number;
  order_net_total: number;
};

function toLocalDateInputValue(date = new Date()) {
  const offsetMs = date.getTimezoneOffset() * 60 * 1000;
  return new Date(date.getTime() - offsetMs).toISOString().slice(0, 10);
}

function toMonthStartInputValue(date = new Date()) {
  return toLocalDateInputValue(new Date(date.getFullYear(), date.getMonth(), 1));
}

function getUtcIsoRangeForLocalDate(dateInput: string, boundary: "start" | "end") {
  if (!dateInput) return null;
  const time = boundary === "start" ? "T00:00:00.000" : "T23:59:59.999";
  const localDate = new Date(`${dateInput}${time}`);
  if (Number.isNaN(localDate.getTime())) return null;
  return localDate.toISOString();
}

function formatDateTime(value: string | null) {
  if (!value) return "-";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleString("en-GB", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function formatMoney(value: number | null | undefined) {
  return (Number(value) || 0).toLocaleString();
}

function normalizeDigits(value: string | null | undefined) {
  return String(value || "").replace(/\D/g, "");
}

function getPaymentStatus(row: Pick<ShipmentDeliveryRequestRow, "payment_amount" | "payment_outstanding_amount">): Exclude<PaymentFilter, "all"> {
  const paid = Number(row.payment_amount) || 0;
  const outstanding = Number(row.payment_outstanding_amount) || 0;
  if (outstanding <= 0) return "settled";
  if (paid > 0) return "partial";
  return "unpaid";
}

function getPaymentStatusLabel(status: Exclude<PaymentFilter, "all">) {
  if (status === "settled") return "ຈ່າຍຄົບແລ້ວ";
  if (status === "partial") return "ຈ່າຍບາງສ່ວນ";
  return "ຍັງບໍ່ຮັບເງິນ";
}

function matchesSearch(row: ReportRow, query: string) {
  const normalizedQuery = query.trim().toLowerCase();
  if (!normalizedQuery) return true;
  const queryDigits = normalizeDigits(query);

  const textHaystacks = [
    row.request_no,
    row.order_code,
    row.factory_bill_code || "",
    row.delivery_person_name,
    row.customer_phone || "",
    row.customer_whatsapp || "",
    row.transport_receiver_name || "",
    row.transport_receiver_phone || "",
    row.transport_branch || "",
    row.transport_city || "",
    row.transport_province || "",
    row.transport_providers.join(" "),
    row.requested_by_name,
    row.admin_name,
    row.note || "",
    row.market_province,
    row.market_district,
    getOrderWorkCategoryLabel(row.work_category),
  ].map((value) => String(value || "").toLowerCase());

  if (textHaystacks.some((value) => value.includes(normalizedQuery))) return true;
  if (!queryDigits) return false;

  const digitHaystacks = [
    row.request_no,
    row.order_code,
    row.factory_bill_code,
    row.customer_phone,
    row.customer_whatsapp,
    row.transport_receiver_phone,
  ].map(normalizeDigits);

  return digitHaystacks.some((value) => value.includes(queryDigits));
}

function filterByDate(rows: ReportRow[], basis: "delivery" | "order", from: string, to: string) {
  const fromUtc = getUtcIsoRangeForLocalDate(from, "start");
  const toUtc = getUtcIsoRangeForLocalDate(to, "end");
  return rows.filter((row) => {
    if (basis === "order") {
      if (from && (!row.order_date || row.order_date < from)) return false;
      return !to || Boolean(row.order_date && row.order_date <= to);
    }
    if (fromUtc && row.delivery_scheduled_at < fromUtc) return false;
    return !toUtc || row.delivery_scheduled_at <= toUtc;
  });
}

const TABS = [
  { value: "overview", label: "ພາບລວມ", icon: ChartColumn },
  { value: "customers", label: "ກຸ່ມລູກຄ້າ", icon: Users },
  { value: "area", label: "ພື້ນທີ່", icon: MapPinned },
  { value: "deliveries", label: "ລາຍການຈັດສົ່ງ", icon: Truck },
] as const;

export default function CustomerDeliveryReportPage() {
  const today = useMemo(() => toLocalDateInputValue(), []);
  const monthStart = useMemo(() => toMonthStartInputValue(), []);

  const [rows, setRows] = useState<ReportRow[]>([]);
  const [requesterOptions, setRequesterOptions] = useState<UserRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState<string | null>(null);
  const [correctionsFailed, setCorrectionsFailed] = useState(false);
  const [exportingPdf, setExportingPdf] = useState(false);

  const [fromDate, setFromDate] = useState(monthStart);
  const [toDate, setToDate] = useState(today);
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [methodFilter, setMethodFilter] = useState<MethodFilter>("all");
  const [paymentFilter, setPaymentFilter] = useState<PaymentFilter>("all");
  const [requesterFilter, setRequesterFilter] = useState("all");
  const [query, setQuery] = useState("");
  const [provinceFilter, setProvinceFilter] = useState("all");
  const [districtFilter, setDistrictFilter] = useState("all");
  const [categoryFilter, setCategoryFilter] = useState("all");
  const [dateBasis, setDateBasis] = useState<"delivery" | "order">("delivery");

  const [tab, setTab] = useState<(typeof TABS)[number]["value"]>("overview");
  const [showMoreFilters, setShowMoreFilters] = useState(false);
  const [customerScope, setCustomerScope] = useState<CustomerScope>("all");
  const [segment, setSegment] = useState<CustomerSegment | null>(null);
  const [requestedPage, setPage] = useState(0);
  const filterProvince = (province: string) => {
    setProvinceFilter(province);
    setDistrictFilter("all");
  };

  const load = async () => {
    setLoading(true);
    setErr(null);

    const [{ data: requestData, error: requestError }, { data: userData, error: userError }, corrections] = await Promise.all([
      fetchAllReportRows<ShipmentDeliveryRequestRow>((from, to) =>
        supabase
          .from("shipment_delivery_requests")
          .select("*")
          .order("delivery_scheduled_at", { ascending: false })
          .order("id", { ascending: true })
          .range(from, to)
          .returns<ShipmentDeliveryRequestRow[]>()
      ),
      supabase.from("users").select("id,full_name,role").order("full_name", { ascending: true }),
      // Reviewed districts from the settings page. The report still works without them.
      authenticatedFetch("/api/delivery-locations")
        .then(async (response) => (response.ok ? ((await response.json()) as { corrections?: LocationCorrection[] }).corrections ?? [] : null))
        .catch(() => null),
    ]);

    if (requestError) {
      setErr(requestError.message);
      setRows([]);
      setLoading(false);
      return;
    }

    if (userError) {
      setErr(userError.message);
      setRequesterOptions([]);
    } else {
      setRequesterOptions((userData ?? []) as UserRow[]);
    }

    setCorrectionsFailed(!corrections);
    const locationCodes = correctionCodes(corrections ?? []);
    const requestRows = (requestData ?? []) as ShipmentDeliveryRequestRow[];
    const userMap = new Map(((userData ?? []) as UserRow[]).map((user) => [user.id, user]));
    const orderIds = [...new Set(requestRows.map((row) => row.order_id).filter(Boolean))];

    let ordersById = new Map<string, OrderRow>();
    if (orderIds.length > 0) {
      const baseColumns = "id,order_code,factory_bill_code,customer_phone,customer_whatsapp,admin_user_id,order_date,short_qty,long_qty,free_qty,net_total";
      let categoriesAvailable = true;
      const { data: orderData, error: orderError } = await fetchReportRowsByIds<OrderRow>(orderIds, async (batchIds) => {
        const result = await supabase.from("orders").select(categoriesAvailable ? `${baseColumns},work_category` : baseColumns).in("id", batchIds).returns<OrderRow[]>();
        if (categoriesAvailable && isMissingWorkCategoryError(result.error)) {
          categoriesAvailable = false;
          return supabase.from("orders").select(baseColumns).in("id", batchIds).returns<OrderRow[]>();
        }
        return result;
      });

      if (orderError) {
        setErr(orderError.message);
        setRows([]);
        setLoading(false);
        return;
      }

      ordersById = new Map(((orderData ?? []) as OrderRow[]).map((order) => [order.id, order]));
    }

    const mergedRows = requestRows.map((row) => {
      const order = ordersById.get(row.order_id);
      const location = getDeliveryMarketLocation(row);
      const market = location.isStorePickup
        ? location
        : resolveDeliveryLocation({ id: row.id, province: row.transport_province, district: row.transport_city }, locationCodes, location);
      const requestedBy = row.requested_by_user_id ? userMap.get(row.requested_by_user_id) : null;
      const adminUser = order?.admin_user_id ? userMap.get(order.admin_user_id) : null;
      const receiverSummary =
        row.delivery_method === "transport"
          ? [row.transport_receiver_name, row.transport_receiver_phone].filter(Boolean).join(" • ") || "-"
          : row.delivery_person_name || "-";
      const transporterSummary =
        row.delivery_method === "transport" ? row.transport_providers.join(", ") || "-" : SHIPMENT_DELIVERY_METHOD_LABELS.pickup;

      return {
        ...row,
        order_code: order?.order_code || "-",
        factory_bill_code: order?.factory_bill_code || null,
        customer_phone: order?.customer_phone || null,
        customer_whatsapp: order?.customer_whatsapp || null,
        admin_user_id: order?.admin_user_id || null,
        requested_by_name: requestedBy?.full_name || "-",
        admin_name: adminUser?.full_name || "-",
        receiver_summary: receiverSummary,
        transporter_summary: transporterSummary,
        order_date: order?.order_date || null,
        work_category: normalizeOrderWorkCategory(order?.work_category),
        market_province: market.province,
        market_district: market.district,
        is_store_pickup: location.isStorePickup,
        shirt_quantity: Math.max(0, Number(order?.short_qty) || 0) + Math.max(0, Number(order?.long_qty) || 0) + Math.max(0, Number(order?.free_qty) || 0),
        order_net_total: Number(order?.net_total) || 0,
      } satisfies ReportRow;
    });

    setRows(mergedRows);
    setLoading(false);
  };

  useEffect(() => {
    const timer = setTimeout(() => {
      void load();
    }, 0);
    return () => clearTimeout(timer);
  }, []);

  const provinceOptions = useMemo(() => [...new Set(rows.map((row) => row.market_province))].sort(), [rows]);
  const districtOptions = useMemo(() => [...new Set(rows.filter((row) => provinceFilter === "all" || row.market_province === provinceFilter).map((row) => row.market_district).filter(Boolean))].sort(), [provinceFilter, rows]);
  const categoryOptions = useMemo(() => buildOrderWorkCategoryFilterOptions(rows), [rows]);

  // Every filter except the date range; customer segments need the full history.
  const undatedRows = useMemo(
    () =>
      rows.filter((row) => {
        if (provinceFilter !== "all" && row.market_province !== provinceFilter) return false;
        if (districtFilter !== "all" && row.market_district !== districtFilter) return false;
        if (categoryFilter !== "all" && (row.work_category || "unclassified") !== categoryFilter) return false;
        if (statusFilter !== "all" && row.status !== statusFilter) return false;
        if (methodFilter !== "all" && row.delivery_method !== methodFilter) return false;
        if (paymentFilter !== "all" && getPaymentStatus(row) !== paymentFilter) return false;
        if (requesterFilter !== "all" && row.requested_by_user_id !== requesterFilter) return false;
        return matchesSearch(row, query);
      }),
    [categoryFilter, districtFilter, methodFilter, paymentFilter, provinceFilter, query, requesterFilter, rows, statusFilter]
  );

  const filteredRows = useMemo(() => filterByDate(undatedRows, dateBasis, fromDate, toDate), [dateBasis, fromDate, toDate, undatedRows]);

  const previousPeriod = useMemo(() => {
    if (!fromDate || !toDate || fromDate > toDate) return null;
    const to = addDays(fromDate, -1);
    const from = addDays(to, -daysBetween(fromDate, toDate));
    // A period that starts before our records would make growth look better than it is.
    const hasHistory = rows.some((row) => {
      const date = dateBasis === "order" ? row.order_date : toLocalDate(row.delivery_scheduled_at);
      return Boolean(date && date <= from);
    });
    return hasHistory ? { label: `${from} – ${to}`, rows: filterByDate(undatedRows, dateBasis, from, to) } : null;
  }, [dateBasis, fromDate, rows, toDate, undatedRows]);

  const profiles = useMemo(() => buildCustomerProfiles(rows, today), [rows, today]);
  const matchingCustomers = useMemo(() => {
    const contacts = new Set(getDeliveredOrders(undatedRows).map(getCustomerContact));
    return profiles.filter((profile) => contacts.has(profile.contact));
  }, [profiles, undatedRows]);
  const scopedCustomers = useMemo(() => {
    if (customerScope === "all") return matchingCustomers;
    const contacts = new Set(getDeliveredOrders(filteredRows).map(getCustomerContact));
    return profiles.filter((profile) => contacts.has(profile.contact));
  }, [customerScope, filteredRows, matchingCustomers, profiles]);
  const missingContactOrders = useMemo(
    () => getDeliveredOrders(customerScope === "all" ? undatedRows : filteredRows).filter((row) => !getCustomerContact(row)).length,
    [customerScope, filteredRows, undatedRows]
  );
  const marketing = useMemo(() => buildDeliveryMarketingSummary(filteredRows), [filteredRows]);

  const summary = useMemo(
    () => ({
      total: filteredRows.length,
      delivered: filteredRows.filter((row) => row.status === "delivered").length,
      pickup: filteredRows.filter((row) => row.delivery_method === "pickup").length,
      transport: filteredRows.filter((row) => row.delivery_method === "transport").length,
      outstandingAmount: filteredRows.reduce((sum, row) => sum + (Number(row.payment_outstanding_amount) || 0), 0),
      paidAmount: filteredRows.reduce((sum, row) => sum + (Number(row.payment_amount) || 0), 0),
    }),
    [filteredRows]
  );

  const presets = useMemo(() => {
    const monthEnd = addDays(monthStart, -1);
    return [
      { label: "ເດືອນນີ້", from: monthStart, to: today },
      { label: "ເດືອນກ່ອນ", from: `${monthEnd.slice(0, 7)}-01`, to: monthEnd },
      { label: "90 ວັນ", from: addDays(today, -89), to: today },
      { label: "ປີນີ້", from: `${today.slice(0, 4)}-01-01`, to: today },
      { label: "ທັງໝົດ", from: "", to: "" },
    ];
  }, [monthStart, today]);

  const extraFilterCount = [districtFilter, statusFilter, methodFilter, paymentFilter, requesterFilter].filter((value) => value !== "all").length;
  const hasFilters = extraFilterCount > 0 || provinceFilter !== "all" || categoryFilter !== "all" || Boolean(query.trim());
  const clearFilters = () => {
    setProvinceFilter("all");
    setDistrictFilter("all");
    setCategoryFilter("all");
    setStatusFilter("all");
    setMethodFilter("all");
    setPaymentFilter("all");
    setRequesterFilter("all");
    setQuery("");
  };

  const categoryLabel = categoryFilter === "all" ? "ທັງໝົດ" : getOrderWorkCategoryLabel(categoryFilter);
  const dateSummary = `${dateBasis === "order" ? "ວັນທີອໍເດີ" : "ນັດສົ່ງ"}: ${fromDate || toDate ? `${fromDate || "-"} -> ${toDate || "-"}` : "ທັງໝົດ"}`;
  const fileSuffix = `${fromDate || "all"}-${toDate || "all"}`;

  const buildDocument = () => ({
    title: "ລາຍງານຈັດສົ່ງລູກຄ້າ",
    subtitle: [
      `ໄລຍະ: ${dateSummary}`,
      `ແຂວງ: ${provinceFilter === "all" ? "ທັງໝົດ" : provinceFilter}`,
      `ເມືອງ: ${districtFilter === "all" ? "ທັງໝົດ" : districtFilter}`,
      `ປະເພດງານ: ${categoryLabel}`,
      `ສະຖານະ: ${statusFilter === "all" ? "ທັງໝົດ" : SHIPMENT_DELIVERY_STATUS_LABELS[statusFilter]}`,
      `ວິທີສົ່ງ: ${methodFilter === "all" ? "ທັງໝົດ" : SHIPMENT_DELIVERY_METHOD_LABELS[methodFilter]}`,
      `ການຮັບເງິນ: ${paymentFilter === "all" ? "ທັງໝົດ" : getPaymentStatusLabel(paymentFilter)}`,
      `ຜູ້ຂໍສົ່ງ: ${requesterFilter === "all" ? "ທັງໝົດ" : requesterOptions.find((item) => item.id === requesterFilter)?.full_name || "-"}`,
      `ຄົ້ນຫາ: ${query || "-"}`,
    ].join(" | "),
    summary: [
      { label: "ລາຍການທັງໝົດ", value: summary.total.toLocaleString() },
      { label: "ສົ່ງມອບແລ້ວ", value: summary.delivered.toLocaleString() },
      { label: "ລູກຄ້າຮັບເອງ", value: summary.pickup.toLocaleString() },
      { label: "ຝາກຂົນສົ່ງ", value: summary.transport.toLocaleString() },
    ],
    headers: ["ເລກຄຳຂໍ", "ອໍເດີ", "ປະເພດງານ", "ແຂວງ / ເມືອງ", "ເບີໂທ", "ນັດສົ່ງ", "ວິທີສົ່ງ", "ຜູ້ຮັບ/ຜູ້ມາຮັບ", "ຈ່າຍແລ້ວ", "ຄ້າງ", "ສະຖານະ"],
    rows: filteredRows.map((row) => [
      row.request_no,
      row.order_code,
      getOrderWorkCategoryLabel(row.work_category),
      `${row.market_province} / ${row.is_store_pickup ? "ຮັບໜ້າຮ້ານ" : row.market_district || UNKNOWN_LOCATION}`,
      row.customer_phone || row.customer_whatsapp || "-",
      formatDateTime(row.delivery_scheduled_at),
      SHIPMENT_DELIVERY_METHOD_LABELS[row.delivery_method],
      row.receiver_summary,
      formatMoney(row.payment_amount),
      formatMoney(row.payment_outstanding_amount),
      SHIPMENT_DELIVERY_STATUS_LABELS[row.status],
    ]),
  });

  const handleExportPdf = async () => {
    setExportingPdf(true);
    try {
      await exportReportDocumentAsPdf(buildDocument(), `customer-delivery-report-${fileSuffix}.pdf`);
    } finally {
      setExportingPdf(false);
    }
  };

  const handleExportExcel = () => {
    const workbook = XLSX.utils.book_new();
    const sheet = XLSX.utils.json_to_sheet(
      filteredRows.map((row) => ({
        request_no: row.request_no,
        order_code: row.order_code,
        order_date: row.order_date || "",
        work_category: getOrderWorkCategoryLabel(row.work_category),
        province: row.market_province,
        district: row.is_store_pickup ? "ຮັບໜ້າຮ້ານ (ບໍ່ລະບຸເມືອງ)" : row.market_district || UNKNOWN_LOCATION,
        factory_bill_code: row.factory_bill_code || "",
        customer_phone: row.customer_phone || row.customer_whatsapp || "",
        scheduled_at: formatDateTime(row.delivery_scheduled_at),
        delivery_method: SHIPMENT_DELIVERY_METHOD_LABELS[row.delivery_method],
        receiver: row.receiver_summary,
        transporters: row.transporter_summary,
        paid_amount: Number(row.payment_amount) || 0,
        outstanding_amount: Number(row.payment_outstanding_amount) || 0,
        payment_method: Number(row.payment_amount) > 0 ? getPaymentMethodsLabel(getShipmentPaymentParts(row).map((part) => part.method)) : "-",
        payment_status: getPaymentStatusLabel(getPaymentStatus(row)),
        status: SHIPMENT_DELIVERY_STATUS_LABELS[row.status],
        requester: row.requested_by_name,
        note: row.note || "",
      }))
    );
    XLSX.utils.book_append_sheet(workbook, sheet, "customer_delivery_report");
    XLSX.writeFile(workbook, `customer-delivery-report-${fileSuffix}.xlsx`);
  };

  const handleExportAnalysis = () => {
    const customerProvinces = new Map(buildCustomerProvinceMap(filteredRows).provinces.map((province) => [province.name, province]));
    const workbook = XLSX.utils.book_new();
    for (const [name, values] of [
      ["provinces", marketing.provinces.map((row) => ({ province: row.province, customers: customerProvinces.get(row.province)?.customers ?? null, missing_customer_orders: customerProvinces.get(row.province)?.missingCustomerOrders ?? null, orders: row.orders, shirts: row.shirts, order_sales: row.sales }))],
      ["districts", marketing.districts.map((row) => ({ province: row.province, district: getDistrictLabel(row), orders: row.orders, shirts: row.shirts, order_sales: row.sales }))],
      ["monthly_work_categories", marketing.categoryMonths.map((row) => ({ order_month: row.month || UNKNOWN_LOCATION, work_category: getOrderWorkCategoryLabel(row.category), orders: row.orders, shirts: row.shirts, order_sales: row.sales }))],
    ] as const) {
      XLSX.utils.book_append_sheet(workbook, XLSX.utils.json_to_sheet([...values]), name);
    }
    XLSX.writeFile(workbook, `customer-delivery-marketing-${fileSuffix}.xlsx`);
  };

  const control = "w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900";
  const secondaryButton = "inline-flex items-center justify-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-bold text-slate-700 hover:bg-slate-50 disabled:opacity-50";
  const tablePage = clampPage(requestedPage, filteredRows.length);

  return (
    <div className="space-y-4 text-slate-900">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">ລາຍງານຈັດສົ່ງລູກຄ້າ</h1>
          <p className="mt-1 text-sm text-slate-500">ລູກຄ້າແມ່ນໃຜ, ຢູ່ໃສ, ສັ່ງຫຍັງ ແລະ ຄວນຕິດຕາມໃຜ</p>
        </div>
        <button type="button" onClick={handleExportAnalysis} disabled={loading || !marketing.totals.orders} className={secondaryButton}>
          <Download size={16} /> ດາວໂຫຼດຜົນວິເຄາະ
        </button>
      </div>

      {err ? (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm font-bold text-rose-700">
          <span>ໂຫຼດຂໍ້ມູນບໍ່ສຳເລັດ: {err}</span>
          <button type="button" onClick={() => void load()} className="rounded-lg border border-rose-200 px-3 py-1.5">ລອງໃໝ່</button>
        </div>
      ) : null}

      <section aria-label="ຕົວກອງລາຍງານ" className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
        <div className="flex flex-wrap items-center gap-2">
          {presets.map((preset) => {
            const selected = fromDate === preset.from && toDate === preset.to;
            return (
              <button key={preset.label} type="button" aria-pressed={selected} onClick={() => { setFromDate(preset.from); setToDate(preset.to); }}
                className={`rounded-lg border px-3 py-2 text-sm font-bold ${selected ? "border-sky-600 bg-sky-600 text-white" : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"}`}>
                {preset.label}
              </button>
            );
          })}
          <div className="flex min-w-0 flex-wrap items-center gap-2 sm:ml-auto">
            <select aria-label="ອີງຊ່ວງວັນທີຈາກ" value={dateBasis} onChange={(event) => setDateBasis(event.target.value as "delivery" | "order")} className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900">
              <option value="delivery">ອີງວັນທີນັດສົ່ງ</option>
              <option value="order">ອີງວັນທີອໍເດີ</option>
            </select>
            <input aria-label="ແຕ່ວັນທີ" type="date" value={fromDate} max={toDate || undefined} onChange={(event) => setFromDate(event.target.value)} className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900" />
            <span className="text-slate-500">–</span>
            <input aria-label="ຫາວັນທີ" type="date" value={toDate} min={fromDate || undefined} onChange={(event) => setToDate(event.target.value)} className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900" />
          </div>
        </div>

        <div className="grid gap-2 md:grid-cols-2 xl:grid-cols-[1.4fr_1fr_1fr_auto_auto]">
          <input aria-label="ຄົ້ນຫາ" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="ຄົ້ນຫາເບີໂທ, ອໍເດີ, ຜູ້ຮັບ, ຂົນສົ່ງ" className={control} />
          <select aria-label="ແຂວງບ່ອນສົ່ງ" value={provinceFilter} onChange={(event) => filterProvince(event.target.value)} className={control}>
            <option value="all">ທຸກແຂວງ</option>
            {provinceOptions.map((province) => <option key={province} value={province}>{province}</option>)}
          </select>
          <select aria-label="ກອງປະເພດງານ" value={categoryFilter} onChange={(event) => setCategoryFilter(event.target.value)} className={control}>
            <option value="all">ທຸກປະເພດງານ</option>
            {categoryOptions.map((category) => <option key={category.value} value={category.value}>{category.label}</option>)}
            <option value="unclassified">ຍັງບໍ່ລະບຸ</option>
          </select>
          <button type="button" aria-expanded={showMoreFilters} onClick={() => setShowMoreFilters((value) => !value)} className={secondaryButton}>
            <SlidersHorizontal size={16} /> ຕົວກອງເພີ່ມ{extraFilterCount ? ` (${extraFilterCount})` : ""}
          </button>
          <button type="button" onClick={clearFilters} disabled={!hasFilters} className={secondaryButton}>
            <X size={16} /> ລ້າງ
          </button>
        </div>

        {showMoreFilters ? (
          <div className="grid gap-2 border-t border-slate-100 pt-3 sm:grid-cols-2 xl:grid-cols-5">
            <select aria-label="ເມືອງບ່ອນສົ່ງ" value={districtFilter} onChange={(event) => setDistrictFilter(event.target.value)} className={control}>
              <option value="all">ທຸກເມືອງ / ຮັບໜ້າຮ້ານ</option>
              {districtOptions.map((district) => <option key={district} value={district}>{district}</option>)}
            </select>
            <select aria-label="ສະຖານະຈັດສົ່ງ" value={statusFilter} onChange={(event) => setStatusFilter(event.target.value as StatusFilter)} className={control}>
              <option value="all">ສະຖານະທັງໝົດ</option>
              {Object.entries(SHIPMENT_DELIVERY_STATUS_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select>
            <select aria-label="ວິທີສົ່ງ" value={methodFilter} onChange={(event) => setMethodFilter(event.target.value as MethodFilter)} className={control}>
              <option value="all">ວິທີສົ່ງທັງໝົດ</option>
              {Object.entries(SHIPMENT_DELIVERY_METHOD_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select>
            <select aria-label="ການຮັບເງິນ" value={paymentFilter} onChange={(event) => setPaymentFilter(event.target.value as PaymentFilter)} className={control}>
              <option value="all">ການຮັບເງິນທັງໝົດ</option>
              <option value="settled">ຈ່າຍຄົບແລ້ວ</option>
              <option value="partial">ຈ່າຍບາງສ່ວນ</option>
              <option value="unpaid">ຍັງບໍ່ຮັບເງິນ</option>
            </select>
            <select aria-label="ຜູ້ຂໍສົ່ງ" value={requesterFilter} onChange={(event) => setRequesterFilter(event.target.value)} className={control}>
              <option value="all">ຜູ້ຂໍສົ່ງທັງໝົດ</option>
              {requesterOptions.map((user) => <option key={user.id} value={user.id}>{user.full_name}</option>)}
            </select>
          </div>
        ) : null}
      </section>

      <div role="tablist" aria-label="ມຸມມອງລາຍງານ" className="flex gap-1 overflow-x-auto border-b border-slate-200">
        {TABS.map(({ value, label, icon: Icon }) => (
          <button key={value} type="button" role="tab" id={`tab-${value}`} aria-selected={tab === value} aria-controls="report-panel" onClick={() => setTab(value)}
            className={`inline-flex shrink-0 items-center gap-2 border-b-2 px-4 py-2.5 text-sm font-bold ${tab === value ? "border-sky-600 text-sky-700" : "border-transparent text-slate-500 hover:text-slate-800"}`}>
            <Icon size={16} /> {label}
          </button>
        ))}
      </div>

      <div role="tabpanel" id="report-panel" aria-labelledby={`tab-${tab}`} className="space-y-4">
        {correctionsFailed && !loading ? (
          <p role="alert" className="rounded-xl bg-amber-50 p-3 text-xs text-amber-800">ໂຫຼດເມືອງທີ່ແກ້ໄຂໄວ້ບໍ່ສຳເລັດ ລາຍງານນີ້ໃຊ້ການເຊື່ອມອັດຕະໂນມັດເທົ່ານັ້ນ</p>
        ) : null}
        {tab !== "deliveries" && !loading ? (
          <>
            {statusFilter !== "all" && statusFilter !== "delivered" ? (
              <p className="rounded-xl bg-amber-50 p-3 text-sm text-amber-800">ໜ້ານີ້ນັບສະເພາະອໍເດີທີ່ສົ່ງມອບແລ້ວ ແຕ່ທ່ານກຳລັງກອງສະຖານະ “{SHIPMENT_DELIVERY_STATUS_LABELS[statusFilter]}”.</p>
            ) : null}
            {tab !== "customers" && (marketing.unclassified > 0 || marketing.missingLocation > 0) ? (
              <p className="rounded-xl bg-amber-50 p-3 text-xs text-amber-800">
                ຂໍ້ມູນບໍ່ຄົບ: ບໍ່ລະບຸປະເພດງານ {marketing.unclassified.toLocaleString()} ອໍເດີ • ເມືອງ/ແຂວງບໍ່ຄົບ {marketing.missingLocation.toLocaleString()} ອໍເດີ
              </p>
            ) : null}
          </>
        ) : null}

        {loading ? (
          <div role="status" className="rounded-2xl border border-slate-200 bg-white py-20 text-center text-sm text-slate-500">ກຳລັງໂຫຼດຂໍ້ມູນ...</div>
        ) : tab === "overview" ? (
          <OverviewPanel
            rows={filteredRows}
            profiles={profiles}
            previousRows={previousPeriod?.rows ?? null}
            previousLabel={previousPeriod?.label ?? ""}
            dateBasis={dateBasis}
            fromDate={fromDate}
            toDate={toDate}
            followUpCount={matchingCustomers.filter((customer) => customer.segment === "at_risk").length}
            onOpenFollowUp={() => { setCustomerScope("all"); setSegment("at_risk"); setTab("customers"); }}
            onOpenArea={() => setTab("area")}
          />
        ) : tab === "customers" ? (
          <CustomersPanel customers={scopedCustomers} scope={customerScope} onScopeChange={setCustomerScope} segment={segment} onSegmentChange={setSegment} missingContactOrders={missingContactOrders} />
        ) : tab === "area" ? (
          <AreaPanel rows={filteredRows} summary={marketing} periodLabel={dateSummary} onProvinceFilter={filterProvince} />
        ) : (
          <>
            <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
              {[
                ["ລາຍການທັງໝົດ", summary.total.toLocaleString(), `ສົ່ງມອບແລ້ວ ${summary.delivered.toLocaleString()}`],
                ["ຮັບເອງ / ຝາກຂົນສົ່ງ", `${summary.pickup.toLocaleString()} / ${summary.transport.toLocaleString()}`, "ຈຳນວນລາຍການ"],
                ["ຮັບເງິນແລ້ວ", summary.paidAmount.toLocaleString(), "ກີບ"],
                ["ຄ້າງຮັບ", summary.outstandingAmount.toLocaleString(), "ກີບ"],
              ].map(([label, value, detail]) => (
                <div key={label} className="min-w-0 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
                  <div className="text-xs text-slate-500">{label}</div>
                  <div className="mt-1 break-words text-xl font-bold text-slate-900">{value}</div>
                  <div className="mt-1 text-xs text-slate-500">{detail}</div>
                </div>
              ))}
            </div>
            <Card
              flush
              title={`ລາຍການຈັດສົ່ງ (${filteredRows.length.toLocaleString()})`}
              note={dateSummary}
              action={
                <div className="flex flex-wrap gap-2">
                  <button type="button" onClick={() => openReportPrintWindow(buildDocument())} disabled={!filteredRows.length} className={secondaryButton}><Printer size={16} /> ພິມ</button>
                  <button type="button" onClick={handleExportPdf} disabled={!filteredRows.length || exportingPdf} className={secondaryButton}><FileDown size={16} /> {exportingPdf ? "ກຳລັງສ້າງ PDF..." : "PDF"}</button>
                  <button type="button" onClick={handleExportExcel} disabled={!filteredRows.length} className={secondaryButton}><Download size={16} /> XLSX</button>
                </div>
              }
            >
              {filteredRows.length ? (
                <>
                  <div className="overflow-x-auto">
                    <table className="w-full text-sm">
                      <thead className="border-y border-slate-100 bg-slate-50 text-xs text-slate-600">
                        <tr>
                          {["ເລກຄຳຂໍ", "ອໍເດີ", "ປະເພດງານ", "ແຂວງ / ເມືອງ", "ເບີໂທລູກຄ້າ", "ນັດສົ່ງ", "ວິທີສົ່ງ", "ຜູ້ຮັບ / ຜູ້ຂໍສົ່ງ"].map((header) => <th key={header} className="whitespace-nowrap p-3 text-left font-bold">{header}</th>)}
                          <th className="whitespace-nowrap p-3 text-right font-bold">ຈ່າຍແລ້ວ</th>
                          <th className="whitespace-nowrap p-3 text-right font-bold">ຄ້າງຮັບ</th>
                          <th className="whitespace-nowrap p-3 text-left font-bold">ສະຖານະ</th>
                        </tr>
                      </thead>
                      <tbody className="text-slate-700">
                        {filteredRows.slice(tablePage * PAGE_SIZE, (tablePage + 1) * PAGE_SIZE).map((row) => (
                          <tr key={row.id} className="border-b border-slate-100 hover:bg-slate-50">
                            <td className="whitespace-nowrap p-3 font-bold text-slate-900">{row.request_no}</td>
                            <td className="whitespace-nowrap p-3">
                              <Link href={`/orders/${row.order_id}/edit`} className="font-bold text-sky-700 hover:underline">{row.order_code}</Link>
                              <div className="text-xs text-slate-500">{row.factory_bill_code || "-"}</div>
                              <div className="text-xs text-slate-500">ວັນທີອໍເດີ: {row.order_date || "-"}</div>
                            </td>
                            <td className="min-w-32 p-3">{getOrderWorkCategoryLabel(row.work_category)}</td>
                            <td className="p-3"><div>{row.market_province}</div><div className="text-xs text-slate-500">{row.is_store_pickup ? "ຮັບໜ້າຮ້ານ (ບໍ່ລະບຸເມືອງ)" : row.market_district || UNKNOWN_LOCATION}</div></td>
                            <td className="whitespace-nowrap p-3 tabular-nums">{row.customer_phone || row.customer_whatsapp || "-"}</td>
                            <td className="whitespace-nowrap p-3 tabular-nums">{formatDateTime(row.delivery_scheduled_at)}</td>
                            <td className="p-3"><div>{SHIPMENT_DELIVERY_METHOD_LABELS[row.delivery_method]}</div>{row.delivery_method === "transport" ? <div className="text-xs text-slate-500">{row.transporter_summary}</div> : null}</td>
                            <td className="p-3"><div>{row.receiver_summary}</div><div className="text-xs text-slate-500">{row.requested_by_name}</div></td>
                            <td className="p-3 text-right tabular-nums">{formatMoney(row.payment_amount)}</td>
                            <td className={`p-3 text-right tabular-nums ${Number(row.payment_outstanding_amount) > 0 ? "font-bold text-rose-700" : ""}`}>{formatMoney(row.payment_outstanding_amount)}</td>
                            <td className="p-3"><span className={`inline-flex whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-bold ${SHIPMENT_DELIVERY_STATUS_STYLES[row.status]}`}>{SHIPMENT_DELIVERY_STATUS_LABELS[row.status]}</span></td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  <Pager page={tablePage} total={filteredRows.length} onChange={setPage} />
                </>
              ) : (
                <EmptyState>ບໍ່ມີລາຍການຕາມຕົວກອງນີ້</EmptyState>
              )}
            </Card>
          </>
        )}
      </div>
    </div>
  );
}
