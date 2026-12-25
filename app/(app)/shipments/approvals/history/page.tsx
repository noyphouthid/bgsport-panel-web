"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Swal from "sweetalert2";
import toast from "react-hot-toast";
import { ChevronLeft, ChevronRight, History, LoaderCircle, Undo2 } from "lucide-react";
import { describeShipmentPayment } from "@/lib/shipment-payment";
import { supabase } from "@/lib/supabase";
import type { AppRole } from "@/lib/access-control";
import {
  getShipmentAttachments,
  SHIPMENT_DELIVERY_METHOD_LABELS,
  type ShipmentDeliveryMethod,
  type ShipmentDeliveryRequestRow,
} from "@/lib/shipment-delivery-requests";
import {
  fetchShipmentApprovalsViaApi,
  formatDateTime,
  formatMoney,
  getErrorMessage,
  type OrderRow,
  type TransportNoteApprovalRow,
  type UserRow,
} from "../_lib";

const PAGE_SIZE = 20;
const REVERT_MIGRATION = "20261220_revert_shipment_delivery_approval.sql";

const REVERT_ERROR_MESSAGES: Record<string, string> = {
  delivery_revert_forbidden: "ສິດນີ້ສຳລັບ super admin ເທົ່ານັ້ນ",
  delivery_revert_reason_required: "ກະລຸນາລະບຸເຫດຜົນ",
  delivery_request_not_found: "ບໍ່ພົບຄຳຂໍສົ່ງມອບ",
  delivery_request_not_delivered: "ຄຳຂໍນີ້ບໍ່ຢູ່ໃນສະຖານະສົ່ງມອບແລ້ວ",
  delivery_order_not_found: "ບໍ່ພົບຂໍ້ມູນອໍເດີ",
  delivery_order_closed: "ອໍເດີນີ້ຖືກປິດງານແລ້ວ ກະລຸນາຍົກເລີກປິດອໍເດີກ່ອນ",
  delivery_shipment_not_latest: "ອໍເດີນີ້ມີການຈັດສົ່ງໃໝ່ກວ່າ ຍົກເລີກໄດ້ສະເພາະການຈັດສົ່ງລ່າສຸດ",
};

function getRevertErrorMessage(message: string) {
  if (message.includes("revert_shipment_delivery_approval") && /(schema cache|does not exist)/i.test(message)) {
    return `ກະລຸນາລັນ ${REVERT_MIGRATION} ໃນ Supabase SQL Editor`;
  }
  const code = Object.keys(REVERT_ERROR_MESSAGES).find((key) => message.includes(key));
  return code ? REVERT_ERROR_MESSAGES[code] : message || "ຍົກເລີກການອະນຸມັດບໍ່ສຳເລັດ";
}

// Compares in the business timezone so a late-evening approval stays on its own day.
const dayFormatter = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Vientiane", year: "numeric", month: "2-digit", day: "2-digit" });
function toDayKey(value: string | null) {
  if (!value) return "";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "" : dayFormatter.format(date);
}

export default function ShipmentApprovalHistoryPage() {
  const [rows, setRows] = useState<ShipmentDeliveryRequestRow[]>([]);
  const [ordersById, setOrdersById] = useState<Record<string, OrderRow>>({});
  const [usersById, setUsersById] = useState<Record<string, UserRow>>({});
  const [transportNotesByRequestId, setTransportNotesByRequestId] = useState<Record<string, TransportNoteApprovalRow>>({});
  const [viewerRole, setViewerRole] = useState<AppRole | null>(null);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState<string | null>(null);
  const [workingId, setWorkingId] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [methodFilter, setMethodFilter] = useState<ShipmentDeliveryMethod | "all">("all");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [page, setPage] = useState(1);
  const loadController = useRef<AbortController | null>(null);

  const load = useCallback(async () => {
    loadController.current?.abort();
    const controller = new AbortController();
    loadController.current = controller;
    setLoading(true);
    setErr(null);
    try {
      const payload = await fetchShipmentApprovalsViaApi("delivered", controller.signal);
      if (controller.signal.aborted) return;
      setViewerRole(payload.viewerRole ?? null);
      setRows(payload.rows ?? []);
      setUsersById(payload.usersById ?? {});
      setOrdersById(payload.ordersById ?? {});
      setTransportNotesByRequestId(payload.transportNotesByRequestId ?? {});
    } catch (error) {
      if (controller.signal.aborted) return;
      setViewerRole(null);
      setErr(getErrorMessage(error, "ໂຫຼດປະຫວັດອະນຸມັດບໍ່ສຳເລັດ"));
    } finally {
      if (!controller.signal.aborted) setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
    return () => loadController.current?.abort();
  }, [load]);

  const filteredRows = useMemo(() => {
    const keyword = query.trim().toLowerCase();
    return rows
      .filter((row) => {
        if (methodFilter !== "all" && row.delivery_method !== methodFilter) return false;
        const day = toDayKey(row.approved_at || row.delivered_at);
        if (dateFrom && (!day || day < dateFrom)) return false;
        if (dateTo && (!day || day > dateTo)) return false;
        if (!keyword) return true;
        const order = ordersById[row.order_id];
        return [
          row.request_no,
          order?.order_code || "",
          order?.factory_bill_code || "",
          usersById[row.requested_by_user_id || ""]?.full_name || "",
          row.delivery_person_name || "",
          row.transport_receiver_name || "",
          row.transport_receiver_phone || "",
        ]
          .join(" ")
          .toLowerCase()
          .includes(keyword);
      })
      .sort((a, b) => String(b.approved_at || b.delivered_at || "").localeCompare(String(a.approved_at || a.delivered_at || "")));
  }, [dateFrom, dateTo, methodFilter, ordersById, query, rows, usersById]);

  useEffect(() => setPage(1), [query, methodFilter, dateFrom, dateTo]);

  const totalCollected = useMemo(
    () => filteredRows.reduce((sum, row) => sum + (Number(row.payment_amount) || 0), 0),
    [filteredRows]
  );

  const handleRevert = async (row: ShipmentDeliveryRequestRow) => {
    if (viewerRole !== "superadmin") {
      toast.error("ສິດນີ້ສຳລັບ super admin ເທົ່ານັ້ນ");
      return;
    }
    const order = ordersById[row.order_id];
    const amount = Number(row.payment_amount) || 0;

    const result = await Swal.fire({
      icon: "warning",
      title: `ຍົກເລີກການອະນຸມັດ ${order?.order_code || row.request_no}?`,
      html:
        `<div style="text-align:left;font-size:14px;line-height:1.7">` +
        `ລະບົບຈະ:<br/>• ລຶບບັນທຶກການຈັດສົ່ງ ແລະ ບັນທຶກຮັບເງິນຂອງການສົ່ງມອບນີ້` +
        (amount > 0 ? `<br/>• ຄືນຍອດຄ້າງ ${formatMoney(amount)} ກີບ ໃຫ້ອໍເດີ` : "") +
        `<br/>• ປ່ຽນອໍເດີກັບເປັນ ຍັງບໍ່ຈັດສົ່ງ<br/>• ສົ່ງຄຳຂໍກັບໄປ ລໍຖ້າອະນຸມັດ</div>`,
      input: "textarea",
      inputLabel: "ເຫດຜົນການຍົກເລີກ",
      inputPlaceholder: "ລະບຸເຫດຜົນ...",
      inputAttributes: { "aria-label": "ເຫດຜົນການຍົກເລີກ" },
      showCancelButton: true,
      confirmButtonText: "ຍົກເລີກການອະນຸມັດ",
      confirmButtonColor: "#e11d48",
      cancelButtonText: "ປິດ",
      reverseButtons: true,
      inputValidator: (value) => (String(value || "").trim() ? null : "ກະລຸນາລະບຸເຫດຜົນ"),
    });
    if (!result.isConfirmed) return;

    setWorkingId(row.id);
    try {
      const { error } = await supabase.rpc("revert_shipment_delivery_approval", {
        p_request_id: row.id,
        p_reason: String(result.value || "").trim(),
      });
      if (error) {
        toast.error(getRevertErrorMessage(error.message));
        return;
      }
      toast.success(`ຍົກເລີກການອະນຸມັດ ${order?.order_code || row.request_no} ແລ້ວ ຄຳຂໍກັບໄປລໍຖ້າອະນຸມັດ`);
      await load();
    } catch (error) {
      toast.error(getRevertErrorMessage(getErrorMessage(error, "")));
    } finally {
      setWorkingId(null);
    }
  };

  if (!loading && !err && viewerRole !== "superadmin") {
    return (
      <div className="rounded-2xl border border-rose-200 bg-rose-50 p-6 text-sm font-semibold text-rose-700">
        ໜ້ານີ້ສະຫງວນໃຫ້ super admin ເທົ່ານັ້ນ
      </div>
    );
  }

  const pageCount = Math.max(1, Math.ceil(filteredRows.length / PAGE_SIZE));
  // A revert can shrink the list below the current page.
  const currentPage = Math.min(page, pageCount);
  const pageStart = (currentPage - 1) * PAGE_SIZE;
  const visibleRows = filteredRows.slice(pageStart, pageStart + PAGE_SIZE);
  const pagerButtonClass = "inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-bold text-slate-700 shadow-sm transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40";
  const inputClass = "w-full rounded-lg border border-slate-200 px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-amber-500";
  const labelClass = "mb-1.5 block text-xs font-bold uppercase tracking-wider text-slate-500";
  const thClass = "p-4 text-left text-[14px] font-bold uppercase tracking-widest";

  return (
    <div className="space-y-6 text-slate-900">
      {workingId ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/35 backdrop-blur-sm">
          <div className="rounded-3xl border border-white/40 bg-white px-8 py-6 text-center shadow-2xl">
            <LoaderCircle className="mx-auto h-10 w-10 animate-spin text-amber-600" />
            <div className="mt-4 text-lg font-black text-slate-900">ກຳລັງຍົກເລີກການອະນຸມັດ...</div>
            <div className="mt-2 text-sm font-medium text-slate-500">ກະລຸນາລໍຖ້າຈົນກວ່າລະບົບຈະດຳເນີນການສຳເລັດ</div>
          </div>
        </div>
      ) : null}

      <div className="flex flex-col gap-3 md:flex-row md:items-end md:justify-between">
        <div>
          <h1 className="flex items-center gap-2 text-3xl font-extrabold tracking-tight text-slate-900">
            <History size={24} className="text-amber-600" />
            ປະຫວັດອະນຸມັດສົ່ງມອບ
          </h1>
          <div className="mt-2 text-sm font-medium text-slate-500">ລາຍການຄຳຂໍທີ່ super admin ອະນຸມັດສົ່ງມອບແລ້ວ. ຍົກເລີກການອະນຸມັດໄດ້ສະເພາະອໍເດີທີ່ຍັງບໍ່ປິດງານ.</div>
        </div>
        <Link href="/shipments/approvals" className="rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-bold text-slate-700 shadow-sm transition hover:bg-slate-50">
          ກັບໄປໜ້າອະນຸມັດ
        </Link>
      </div>

      {err ? (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm font-medium text-rose-700">
          <span>ຂໍ້ຜິດພາດ: {err}</span>
          <button type="button" onClick={() => void load()} disabled={loading} className="rounded-lg border border-rose-200 bg-white px-3 py-2 font-bold disabled:opacity-50">
            ລອງໃໝ່
          </button>
        </div>
      ) : null}

      <div className="rounded-2xl border border-slate-100 bg-white p-5 shadow-sm">
        <div className="grid grid-cols-1 gap-4 md:grid-cols-[1fr,200px,170px,170px]">
          <div>
            <label className={labelClass}>ຄົ້ນຫາ</label>
            <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="ລະຫັດອໍເດີ / ບິນໂຮງງານ / ຜູ້ຂໍ / ຜູ້ຮັບ" className={inputClass} />
          </div>
          <div>
            <label className={labelClass}>ຮູບແບບ</label>
            <select value={methodFilter} onChange={(e) => setMethodFilter(e.target.value as ShipmentDeliveryMethod | "all")} className={inputClass}>
              <option value="all">ທັງໝົດ</option>
              <option value="pickup">{SHIPMENT_DELIVERY_METHOD_LABELS.pickup}</option>
              <option value="transport">{SHIPMENT_DELIVERY_METHOD_LABELS.transport}</option>
            </select>
          </div>
          <div>
            <label className={labelClass}>ອະນຸມັດຈາກວັນທີ</label>
            <input type="date" value={dateFrom} max={dateTo || undefined} onChange={(e) => setDateFrom(e.target.value)} className={inputClass} />
          </div>
          <div>
            <label className={labelClass}>ຫາວັນທີ</label>
            <input type="date" value={dateTo} min={dateFrom || undefined} onChange={(e) => setDateTo(e.target.value)} className={inputClass} />
          </div>
        </div>
      </div>

      <div className="overflow-hidden rounded-2xl border border-slate-100 bg-white shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-50 bg-slate-50/50 p-4">
          <div className="text-sm font-bold uppercase tracking-widest text-slate-700">ລາຍການສົ່ງມອບແລ້ວ</div>
          <div className="text-xs font-bold text-slate-500">
            {loading ? "ກຳລັງໂຫຼດ..." : `${filteredRows.length} ລາຍການ • ຮັບເງິນລວມ ${formatMoney(totalCollected)} ກີບ`}
          </div>
        </div>

        <div className="overflow-x-auto">
          <table aria-busy={loading} className="w-full border-collapse text-sm">
            <thead>
              <tr className="border-b border-slate-100 text-slate-700">
                <th className={thClass}>ລະຫັດອໍເດີ</th>
                <th className={thClass}>ຮູບແບບ</th>
                <th className={thClass}>ຜູ້ຂໍ / ຜູ້ສົ່ງ</th>
                <th className={thClass}>ລາຍລະອຽດ</th>
                <th className={thClass}>ອະນຸມັດ</th>
                <th className={`${thClass} text-center`}>ຈັດການ</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-50">
              {loading ? (
                <tr>
                  <td colSpan={6} className="p-12 text-center">
                    <div role="status" aria-live="polite" className="flex flex-col items-center gap-3 text-sm font-semibold text-slate-500">
                      <LoaderCircle aria-hidden="true" className="h-9 w-9 animate-spin text-amber-600" />
                      <span>ກຳລັງໂຫຼດລາຍການ...</span>
                    </div>
                  </td>
                </tr>
              ) : visibleRows.length === 0 ? (
                <tr>
                  <td colSpan={6} className="p-10 text-center font-medium text-slate-400">ບໍ່ພົບລາຍການ</td>
                </tr>
              ) : (
                visibleRows.map((row) => {
                  const order = ordersById[row.order_id];
                  const requester = usersById[row.requested_by_user_id || ""];
                  const approver = usersById[row.approved_by_user_id || row.delivered_by_user_id || ""];
                  const transportNote = transportNotesByRequestId[row.id];
                  const orderClosed = order?.status === "completed";
                  return (
                    <tr key={row.id} className="align-top hover:bg-slate-50/70">
                      <td className="p-4">
                        {order ? (
                          <Link href={`/orders/${order.id}/edit`} className="font-black text-slate-900 underline-offset-4 hover:underline">
                            {order.order_code}
                          </Link>
                        ) : (
                          <div className="font-black text-slate-900">-</div>
                        )}
                        <div className="text-xs font-medium text-slate-500">ບິນໂຮງງານ: {order?.factory_bill_code?.trim() || "-"}</div>
                        <div className="text-xs font-medium text-slate-400">{row.request_no}</div>
                      </td>
                      <td className="p-4">
                        <div className="font-bold text-slate-700">{SHIPMENT_DELIVERY_METHOD_LABELS[row.delivery_method]}</div>
                        <div className="text-xs text-slate-500">ສົ່ງມອບ: {formatDateTime(row.delivered_at)}</div>
                      </td>
                      <td className="p-4">
                        <div className="font-semibold text-slate-700">{requester?.full_name || "-"}</div>
                        <div className="text-xs text-slate-500">ຜູ້ຈັດສົ່ງ: {row.delivery_person_name || "-"}</div>
                      </td>
                      <td className="p-4">
                        <div className="max-w-[340px] font-medium text-slate-600">
                          ຮັບເງິນ: {describeShipmentPayment(row) || formatMoney(row.payment_amount)}
                          {row.delivery_method === "transport" ? ` • ຜູ້ຮັບ: ${row.transport_receiver_name || "-"} / ${row.transport_receiver_phone || "-"}` : ""}
                        </div>
                        {row.delivery_method === "transport" ? (
                          <div className="mt-1 text-xs text-slate-500">
                            {row.transport_providers.join(", ") || "-"} {row.transport_branch ? `• ${row.transport_branch}` : ""}
                            {transportNote ? (
                              <>
                                {" • "}
                                <Link href={`/shipments/transport-note?id=${transportNote.id}`} className="font-bold text-sky-700 underline">
                                  ເບິ່ງໃບຝາກ
                                </Link>
                              </>
                            ) : null}
                          </div>
                        ) : null}
                        <div className="mt-2 flex flex-wrap gap-3">
                          {getShipmentAttachments(row, "transfer_slips").map((item, index) => (
                            <a key={item.url} href={item.url} target="_blank" rel="noreferrer" className="text-xs font-bold text-sky-700 underline">
                              ເບິ່ງສະລິບ {index + 1}
                            </a>
                          ))}
                          {getShipmentAttachments(row, "handoff_photos").map((item, index) => (
                            <a key={item.url} href={item.url} target="_blank" rel="noreferrer" className="text-xs font-bold text-sky-700 underline">
                              ເບິ່ງຮູບສິນຄ້າ {index + 1}
                            </a>
                          ))}
                        </div>
                        {row.note ? <div className="mt-2 text-xs font-medium text-slate-500">ໝາຍເຫດ: {row.note}</div> : null}
                      </td>
                      <td className="p-4">
                        <div className="font-semibold text-slate-700">{formatDateTime(row.approved_at)}</div>
                        <div className="text-xs text-slate-500">ໂດຍ: {approver?.full_name || "-"}</div>
                      </td>
                      <td className="p-4 text-center">
                        {orderClosed ? (
                          <span className="text-xs font-bold text-slate-400">ອໍເດີປິດງານແລ້ວ</span>
                        ) : (
                          <button
                            type="button"
                            onClick={() => void handleRevert(row)}
                            disabled={workingId !== null}
                            className="inline-flex items-center gap-1 rounded-lg bg-rose-50 px-3 py-1.5 text-xs font-black text-rose-700 transition hover:bg-rose-100 disabled:opacity-50"
                          >
                            <Undo2 size={14} />
                            ຍົກເລີກການອະນຸມັດ
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {!loading && filteredRows.length > PAGE_SIZE ? (
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-50 p-4">
            <div className="text-xs font-bold text-slate-500">
              ລາຍການທີ {pageStart + 1}-{pageStart + visibleRows.length} ຈາກ {filteredRows.length} • ໜ້າ {currentPage}/{pageCount}
            </div>
            <div className="flex gap-2">
              <button type="button" onClick={() => setPage(currentPage - 1)} disabled={currentPage <= 1} className={pagerButtonClass}>
                <ChevronLeft size={16} />
                ກ່ອນໜ້າ
              </button>
              <button type="button" onClick={() => setPage(currentPage + 1)} disabled={currentPage >= pageCount} className={pagerButtonClass}>
                ລາຍການຖັດໄປ
                <ChevronRight size={16} />
              </button>
            </div>
          </div>
        ) : null}
      </div>
    </div>
  );
}
