"use client";

import { useEffect, useMemo, useState } from "react";
import * as XLSX from "xlsx";
import { Download } from "lucide-react";
import toast from "react-hot-toast";
import { supabase } from "@/lib/supabase";
import { getTotalShirtQty } from "@/lib/order-quantities";
import { useOrderTypeOptions } from "@/lib/order-code-options";
import { fetchAllReportRows } from "@/lib/report-query";
import { getLocalPeriodRange } from "@/lib/factory-import-report";
import {
  getPaymentMethodsLabel,
  getShipperKey,
  mergeShipmentsByOrder,
  summarizeShipmentsByShipper,
  type ShipmentPaymentMethod,
  type ShipmentRecordInput,
  type ShippedOrderReportRow,
} from "@/lib/shipped-order-report";
import { getShipmentRecordMethods } from "@/lib/shipment-payment";
import { MonthFilter, PrefixFilter, buildMonthOptions, buildYearOptions, matchPrefix } from "../_lib";

type ShipmentRecordRow = {
  order_id: string;
  shipped_at: string;
  shipped_by: string;
  collected_amount: number | null;
  payment_method: ShipmentPaymentMethod | null;
  shipment_payments?: Array<{ payment_method: ShipmentPaymentMethod }>;
  orders: {
    order_code: string;
    factory_bill_code: string | null;
    net_total: number;
    short_qty: number;
    long_qty: number;
    free_qty: number;
  } | null;
};

type PaymentFilter = "all" | "cash" | "transfer" | "none";

const ALL_SHIPPERS = "ALL";

function formatDateTime(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleString("en-GB", { year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" });
}

function matchPayment(row: ShippedOrderReportRow, filter: PaymentFilter) {
  if (filter === "all") return true;
  if (filter === "none") return row.collectedAmount <= 0;
  return row.paymentMethods.includes(filter);
}

export default function ShippedOrdersReportPage() {
  const now = new Date();
  const [month, setMonth] = useState<MonthFilter>(now.getMonth() + 1);
  const [year, setYear] = useState(now.getFullYear());
  const [prefix, setPrefix] = useState<PrefixFilter>("ALL");
  const [shipperFilter, setShipperFilter] = useState(ALL_SHIPPERS);
  const [paymentFilter, setPaymentFilter] = useState<PaymentFilter>("all");

  const [shipments, setShipments] = useState<ShippedOrderReportRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState<string | null>(null);
  const { options: orderTypeOptions } = useOrderTypeOptions(true);
  const prefixOptions = useMemo(() => ["ALL", ...orderTypeOptions, "OTHER"], [orderTypeOptions]);

  useEffect(() => {
    let cancelled = false;
    const timer = setTimeout(async () => {
      setLoading(true);
      setErr(null);
      setShipments([]);

      const { start, endExclusive } = getLocalPeriodRange(year, month);
      const { data, error } = await fetchAllReportRows<ShipmentRecordRow>((from, to) =>
        supabase
          .from("shipment_records")
          .select("order_id,shipped_at,shipped_by,collected_amount,payment_method,shipment_payments(payment_method),orders!inner(order_code,factory_bill_code,net_total,short_qty,long_qty,free_qty)")
          .gte("shipped_at", start)
          .lt("shipped_at", endExclusive)
          .order("id", { ascending: true })
          .range(from, to)
          .returns<ShipmentRecordRow[]>()
      );
      if (cancelled) return;

      if (error) {
        setErr(error.message);
        toast.error(`ໂຫຼດຂໍ້ມູນການຈັດສົ່ງບໍ່ສຳເລັດ: ${error.message}`);
        setLoading(false);
        return;
      }

      const records = (data ?? []).flatMap((item) => {
        if (!item.orders) return [];
        return [{
          orderId: item.order_id,
          orderCode: item.orders.order_code,
          factoryBillCode: item.orders.factory_bill_code,
          shippedAt: item.shipped_at,
          shippedBy: item.shipped_by,
          shirts: getTotalShirtQty(item.orders),
          netTotal: Number(item.orders.net_total) || 0,
          collectedAmount: Number(item.collected_amount) || 0,
          paymentMethod: item.payment_method,
          paymentMethods: getShipmentRecordMethods(item),
        } satisfies ShipmentRecordInput];
      });
      setShipments(mergeShipmentsByOrder(records));
      setLoading(false);
    }, 0);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [year, month]);

  const shipperOptions = useMemo(() => summarizeShipmentsByShipper(shipments).sort((a, b) => a.shipperName.localeCompare(b.shipperName)), [shipments]);
  // A name chosen for one period may not exist in the next one.
  const effectiveShipper = shipperOptions.some((option) => option.shipperKey === shipperFilter) ? shipperFilter : ALL_SHIPPERS;

  const detailRows = useMemo(
    () =>
      shipments.filter(
        (row) =>
          matchPrefix(row.orderCode, prefix) &&
          matchPayment(row, paymentFilter) &&
          (effectiveShipper === ALL_SHIPPERS || getShipperKey(row.shippedBy) === effectiveShipper)
      ),
    [shipments, prefix, paymentFilter, effectiveShipper]
  );
  const summaryRows = useMemo(() => summarizeShipmentsByShipper(detailRows), [detailRows]);
  const totals = useMemo(
    () =>
      summaryRows.reduce(
        (acc, row) => ({
          orders: acc.orders + row.ordersTotal,
          shirts: acc.shirts + row.shirtsTotal,
          collected: acc.collected + row.collectedTotal,
          value: acc.value + row.valueTotal,
        }),
        { orders: 0, shirts: 0, collected: 0, value: 0 }
      ),
    [summaryRows]
  );

  const exportExcel = () => {
    if (summaryRows.length === 0) {
      toast.error("ບໍ່ມີຂໍ້ມູນສຳລັບດາວໂຫຼດ");
      return;
    }
    const periodLabel = month === "ALL" ? `${year}-ALL` : `${year}-${String(month).padStart(2, "0")}`;
    const summarySheet = XLSX.utils.json_to_sheet([
      ...summaryRows.map((row) => ({
        "ຜູ້ຈັດສົ່ງ": row.shipperName,
        "ຈຳນວນອໍເດີ້ລວມ": row.ordersTotal,
        "ຈຳນວນເສື້ອລວມ": row.shirtsTotal,
        "ຍອດຮັບເງິນລວມ": row.collectedTotal,
        "ມູນຄ່າລວມ": row.valueTotal,
      })),
      {
        "ຜູ້ຈັດສົ່ງ": "ລວມທັງໝົດ",
        "ຈຳນວນອໍເດີ້ລວມ": totals.orders,
        "ຈຳນວນເສື້ອລວມ": totals.shirts,
        "ຍອດຮັບເງິນລວມ": totals.collected,
        "ມູນຄ່າລວມ": totals.value,
      },
    ]);
    const detailSheet = XLSX.utils.json_to_sheet(
      detailRows.map((row) => ({
        "ວັນທີຈັດສົ່ງ": formatDateTime(row.shippedAt),
        "ຜູ້ຈັດສົ່ງ": row.shippedBy,
        "ລະຫັດອໍເດີ": row.orderCode,
        "ບິນໂຮງງານ": row.factoryBillCode?.trim() || "-",
        "ຈຳນວນເສື້ອ": row.shirts,
        "ຍອດຮັບເງິນ": row.collectedAmount,
        "ວິທີຮັບເງິນ": getPaymentMethodsLabel(row.paymentMethods),
        "ຍອດສຸດທິ": row.netTotal,
      }))
    );
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, summarySheet, "shipment_summary");
    XLSX.utils.book_append_sheet(workbook, detailSheet, "shipped_orders");
    XLSX.writeFile(workbook, `shipment-summary-${periodLabel}.xlsx`);
    toast.success("ດາວໂຫຼດລາຍງານສຳເລັດ");
  };

  const selectClassName = "border border-slate-200 rounded-lg px-3 py-2 text-sm font-bold bg-white text-slate-900";

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-black text-slate-900">ລາຍງານການຈັດສົ່ງສິນຄ້າ</h1>
        <div className="text-sm font-medium text-slate-500">ນັບຕາມວັນທີຈັດສົ່ງ ແລະ ຊື່ຜູ້ຈັດສົ່ງ ຈາກລາຍການອໍເດີຈັດສົ່ງແລ້ວ</div>
      </div>

      {err && <div className="bg-red-50 border border-red-200 text-red-700 p-3 rounded-xl text-sm font-bold">Error: {err}</div>}

      <div className="bg-white p-4 rounded-2xl border border-slate-100 shadow-sm space-y-4">
        <div className="grid grid-cols-1 md:grid-cols-5 gap-3">
          <select aria-label="ເດືອນ" value={month} onChange={(e) => setMonth(e.target.value === "ALL" ? "ALL" : Number(e.target.value))} className={selectClassName}>
            {buildMonthOptions().map((m) => <option key={m.value} value={m.value}>{m.label}</option>)}
          </select>
          <select aria-label="ປີ" value={year} onChange={(e) => setYear(Number(e.target.value))} className={selectClassName}>
            {buildYearOptions().map((y) => <option key={y} value={y}>{y}</option>)}
          </select>
          <select aria-label="ປະເພດລະຫັດ" value={prefix} onChange={(e) => setPrefix(e.target.value as PrefixFilter)} className={selectClassName}>
            {prefixOptions.map((p) => <option key={p} value={p}>{p}</option>)}
          </select>
          <select aria-label="ຜູ້ຈັດສົ່ງ" value={effectiveShipper} onChange={(e) => setShipperFilter(e.target.value)} className={selectClassName}>
            <option value={ALL_SHIPPERS}>ຜູ້ຈັດສົ່ງທັງໝົດ</option>
            {shipperOptions.map((option) => (
              <option key={option.shipperKey} value={option.shipperKey}>{option.shipperName}</option>
            ))}
          </select>
          <select aria-label="ການຮັບເງິນ" value={paymentFilter} onChange={(e) => setPaymentFilter(e.target.value as PaymentFilter)} className={selectClassName}>
            <option value="all">ການຮັບເງິນທັງໝົດ</option>
            <option value="cash">ເງິນສົດ</option>
            <option value="transfer">ໂອນເງິນ</option>
            <option value="none">ບໍ່ມີການຮັບເງິນ</option>
          </select>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
          <div className="bg-slate-50 border border-slate-100 rounded-xl p-3">
            <div className="text-xs text-slate-700 font-bold uppercase">ຈຳນວນອໍເດີ້ລວມ</div>
            <div className="text-xl font-black text-slate-900">{totals.orders.toLocaleString()}</div>
          </div>
          <div className="bg-slate-50 border border-slate-100 rounded-xl p-3">
            <div className="text-xs text-slate-700 font-bold uppercase">ຈຳນວນເສື້ອລວມ</div>
            <div className="text-xl font-black text-emerald-600">{totals.shirts.toLocaleString()}</div>
          </div>
          <div className="bg-slate-50 border border-slate-100 rounded-xl p-3">
            <div className="text-xs text-slate-700 font-bold uppercase">ຍອດຮັບເງິນລວມ</div>
            <div className="text-xl font-black text-emerald-700">{totals.collected.toLocaleString()}</div>
          </div>
          <div className="bg-slate-50 border border-slate-100 rounded-xl p-3">
            <div className="text-xs text-slate-700 font-bold uppercase">ມູນຄ່າລວມ</div>
            <div className="text-xl font-black text-sky-700">{totals.value.toLocaleString()}</div>
          </div>
        </div>

        <div className="flex justify-end">
          <button onClick={exportExcel} disabled={summaryRows.length === 0} className="inline-flex items-center gap-2 bg-emerald-600 text-white px-4 py-2 rounded-lg text-sm font-black hover:bg-emerald-700 transition-colors disabled:opacity-50">
            <Download size={16} />
            ດາວໂຫຼດ Excel
          </button>
        </div>
      </div>

      <div className="bg-white rounded-2xl border border-slate-100 shadow-sm overflow-hidden">
        <div className="p-4 border-b bg-slate-50 text-sm font-black text-slate-800 uppercase">ສະຫຼຸບຕາມພະນັກງານ ({summaryRows.length})</div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-slate-50/70 text-slate-700 border-b border-slate-100">
              <tr>
                <th className="p-3 text-left text-xs uppercase font-black">ຜູ້ຈັດສົ່ງ</th>
                <th className="p-3 text-right text-xs uppercase font-black">ຈຳນວນອໍເດີ້ລວມ</th>
                <th className="p-3 text-right text-xs uppercase font-black">ຈຳນວນເສື້ອລວມ</th>
                <th className="p-3 text-right text-xs uppercase font-black">ຍອດຮັບເງິນລວມ</th>
                <th className="p-3 text-right text-xs uppercase font-black">ມູນຄ່າລວມ</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-50">
              {summaryRows.length === 0 ? (
                <tr>
                  <td className="p-8 text-center text-slate-500 font-bold" colSpan={5}>{loading ? "ກຳລັງໂຫຼດ..." : "ບໍ່ມີຂໍ້ມູນ"}</td>
                </tr>
              ) : (
                summaryRows.map((row) => (
                  <tr key={row.shipperKey}>
                    <td className="p-3 font-black text-slate-900">{row.shipperName}</td>
                    <td className="p-3 text-right text-slate-900 font-black">{row.ordersTotal.toLocaleString()}</td>
                    <td className="p-3 text-right text-slate-800">{row.shirtsTotal.toLocaleString()}</td>
                    <td className="p-3 text-right text-emerald-700 font-bold">{row.collectedTotal.toLocaleString()}</td>
                    <td className="p-3 text-right text-sky-700 font-bold">{row.valueTotal.toLocaleString()}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      <div className="bg-white rounded-2xl border border-slate-100 shadow-sm overflow-hidden">
        <div className="p-4 border-b bg-slate-50 text-sm font-black text-slate-800 uppercase">ອໍເດີທີ່ຈັດສົ່ງ ({detailRows.length})</div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-slate-50/70 text-slate-700 border-b border-slate-100">
              <tr>
                <th className="p-3 text-left text-xs uppercase font-black">ວັນທີຈັດສົ່ງ</th>
                <th className="p-3 text-left text-xs uppercase font-black">ຜູ້ຈັດສົ່ງ</th>
                <th className="p-3 text-left text-xs uppercase font-black">ລະຫັດອໍເດີ</th>
                <th className="p-3 text-left text-xs uppercase font-black">ບິນໂຮງງານ</th>
                <th className="p-3 text-right text-xs uppercase font-black">ຈຳນວນເສື້ອ</th>
                <th className="p-3 text-right text-xs uppercase font-black">ຍອດຮັບເງິນ</th>
                <th className="p-3 text-left text-xs uppercase font-black">ວິທີຮັບເງິນ</th>
                <th className="p-3 text-right text-xs uppercase font-black">ຍອດສຸດທິ</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-50">
              {detailRows.length === 0 ? (
                <tr>
                  <td className="p-8 text-center text-slate-500 font-bold" colSpan={8}>{loading ? "ກຳລັງໂຫຼດ..." : "ບໍ່ມີຂໍ້ມູນ"}</td>
                </tr>
              ) : (
                detailRows.map((row) => (
                  <tr key={row.orderId}>
                    <td className="p-3 whitespace-nowrap text-slate-700">{formatDateTime(row.shippedAt)}</td>
                    <td className="p-3 font-bold text-slate-800">{row.shippedBy}</td>
                    <td className="p-3 font-black text-slate-900">{row.orderCode}</td>
                    <td className="p-3 text-slate-600">{row.factoryBillCode?.trim() || "-"}</td>
                    <td className="p-3 text-right text-slate-800">{row.shirts.toLocaleString()}</td>
                    <td className="p-3 text-right text-emerald-700 font-bold">{row.collectedAmount.toLocaleString()}</td>
                    <td className="p-3 text-slate-600">{getPaymentMethodsLabel(row.paymentMethods)}</td>
                    <td className="p-3 text-right text-sky-700 font-bold">{row.netTotal.toLocaleString()}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
