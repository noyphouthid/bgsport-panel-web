import { useMemo, useState } from "react";
import * as XLSX from "xlsx";
import { Clock3, Crown, Download, MessageCircle, Repeat2, UserPlus, UserX, type LucideIcon } from "lucide-react";
import { ACTIVE_DAYS, CUSTOMER_SEGMENTS, LAPSED_DAYS, LOYAL_ORDERS, getWhatsAppLink, type CustomerProfile, type CustomerSegment } from "@/lib/customer-segments";
import { getOrderWorkCategoryLabel } from "@/lib/order-work-category";
import { Card, EmptyState, PAGE_SIZE, Pager, Segmented, clampPage, formatCompact, formatPercent } from "./ui";

const SEGMENTS: Record<CustomerSegment, { label: string; rule: string; action: string; style: string; icon: LucideIcon }> = {
  loyal: { label: "ລູກຄ້າປະຈຳ", rule: `${LOYAL_ORDERS} ອໍເດີຂຶ້ນໄປ, ສັ່ງພາຍໃນ ${ACTIVE_DAYS} ວັນ`, action: "ໃຫ້ສິດພິເສດ, ຂໍໃຫ້ແນະນຳໝູ່", style: "bg-emerald-100 text-emerald-800", icon: Crown },
  repeat: { label: "ຊື້ຊ້ຳ", rule: `2 ອໍເດີ, ສັ່ງພາຍໃນ ${ACTIVE_DAYS} ວັນ`, action: "ສະເໜີງານຕໍ່ໄປ ໃຫ້ເປັນລູກຄ້າປະຈຳ", style: "bg-sky-100 text-sky-800", icon: Repeat2 },
  new: { label: "ລູກຄ້າໃໝ່", rule: `ອໍເດີທຳອິດ, ພາຍໃນ ${ACTIVE_DAYS} ວັນ`, action: "ຂໍຄຳຕິຊົມ, ສະເໜີອໍເດີທີສອງ", style: "bg-indigo-100 text-indigo-800", icon: UserPlus },
  at_risk: { label: "ຄວນຕິດຕາມ", rule: `ບໍ່ໄດ້ສັ່ງ ${ACTIVE_DAYS + 1}–${LAPSED_DAYS} ວັນ`, action: "ທັກຫາກ່ອນຈະຫາຍໄປ", style: "bg-amber-100 text-amber-800", icon: Clock3 },
  lapsed: { label: "ຫາຍໄປ", rule: `ບໍ່ໄດ້ສັ່ງເກີນ ${LAPSED_DAYS} ວັນ`, action: "ສົ່ງໂປຣໂມຊັນດຶງກັບມາ", style: "bg-slate-200 text-slate-700", icon: UserX },
};

export type CustomerScope = "all" | "period";
type SortKey = "sales" | "orders" | "recent" | "oldest";
const SORTS: Record<SortKey, { label: string; compare: (a: CustomerProfile, b: CustomerProfile) => number }> = {
  sales: { label: "ຍອດຊື້ຫຼາຍສຸດ", compare: (a, b) => b.sales - a.sales },
  orders: { label: "ອໍເດີຫຼາຍສຸດ", compare: (a, b) => b.orders - a.orders || b.sales - a.sales },
  recent: { label: "ສັ່ງຫຼ້າສຸດ", compare: (a, b) => b.lastDate.localeCompare(a.lastDate) || b.sales - a.sales },
  oldest: { label: "ບໍ່ໄດ້ສັ່ງດົນສຸດ", compare: (a, b) => a.lastDate.localeCompare(b.lastDate) || b.sales - a.sales },
};

function formatPhone(contact: string) {
  return /^20\d{8}$/.test(contact) ? `020 ${contact.slice(2, 6)} ${contact.slice(6)}` : contact;
}

export function CustomersPanel({ customers, scope, onScopeChange, segment, onSegmentChange, missingContactOrders }: {
  customers: readonly CustomerProfile[];
  scope: CustomerScope;
  onScopeChange: (scope: CustomerScope) => void;
  segment: CustomerSegment | null;
  onSegmentChange: (segment: CustomerSegment | null) => void;
  missingContactOrders: number;
}) {
  const [sort, setSort] = useState<SortKey>("sales");
  const [requestedPage, setPage] = useState(0);
  const groups = useMemo(() => CUSTOMER_SEGMENTS.map((key) => {
    const members = customers.filter((customer) => customer.segment === key);
    return { key, count: members.length, sales: members.reduce((sum, customer) => sum + customer.sales, 0) };
  }), [customers]);
  const visible = useMemo(() => customers.filter((customer) => !segment || customer.segment === segment).sort(SORTS[sort].compare), [customers, segment, sort]);
  const page = clampPage(requestedPage, visible.length);

  const exportCustomers = () => {
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, XLSX.utils.json_to_sheet(visible.map((customer) => ({
      phone: formatPhone(customer.contact),
      whatsapp_link: getWhatsAppLink(customer.contact) || "",
      latest_receiver: customer.receiverName,
      segment: SEGMENTS[customer.segment].label,
      latest_province: customer.province,
      top_work_category: getOrderWorkCategoryLabel(customer.topCategory),
      orders: customer.orders,
      shirts: customer.shirts,
      order_sales: customer.sales,
      first_order: customer.firstDate,
      last_order: customer.lastDate,
      days_since_last_order: customer.daysSince,
    }))), "customers");
    XLSX.writeFile(workbook, `customers-${segment || "all"}.xlsx`);
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="max-w-3xl text-xs text-slate-500">
          ກຸ່ມຄິດຈາກປະຫວັດອໍເດີທີ່ສົ່ງມອບແລ້ວທັງໝົດຈົນຮອດມື້ນີ້. “ລູກຄ້າທັງໝົດ” ບໍ່ອີງຊ່ວງວັນທີ ແຕ່ຍັງອີງຕົວກອງແຂວງ, ປະເພດງານ ແລະ ອື່ນໆ. ລູກຄ້າ 1 ຄົນ = 1 ເບີໂທ.
        </p>
        <Segmented label="ຂອບເຂດລູກຄ້າ" value={scope} onChange={(value) => { onScopeChange(value); setPage(0); }} options={[{ value: "all", label: "ລູກຄ້າທັງໝົດ" }, { value: "period", label: "ສະເພາະຜູ້ຊື້ໃນຊ່ວງວັນທີ" }]} />
      </div>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5">
        {groups.map(({ key, count, sales }) => {
          const { icon: Icon, ...info } = SEGMENTS[key];
          const selected = segment === key;
          return (
            <button key={key} type="button" aria-pressed={selected} onClick={() => { onSegmentChange(selected ? null : key); setPage(0); }}
              className={`rounded-2xl border bg-white p-4 text-left shadow-sm ${selected ? "border-sky-600 ring-1 ring-sky-600" : "border-slate-200 hover:bg-slate-50"}`}>
              <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-bold ${info.style}`}><Icon size={14} />{info.label}</span>
              <span className="mt-3 flex items-baseline gap-2"><span className="text-2xl font-bold text-slate-900">{count.toLocaleString("en-US")}</span><span className="text-xs text-slate-500">ຄົນ • {formatPercent(customers.length ? count / customers.length : 0)}</span></span>
              <span className="mt-1 block text-sm text-slate-600">ຍອດຊື້ {formatCompact(sales)} ກີບ</span>
              <span className="mt-3 block text-xs text-slate-500">{info.rule}</span>
              <span className="mt-1 block text-xs font-bold text-slate-700">{info.action}</span>
            </button>
          );
        })}
      </div>

      <Card flush title={`${segment ? SEGMENTS[segment].label : "ລາຍຊື່ລູກຄ້າ"} (${visible.length.toLocaleString("en-US")})`}
        note={missingContactOrders ? `ອີກ ${missingContactOrders.toLocaleString("en-US")} ອໍເດີບໍ່ມີເບີໂທທີ່ໃຊ້ໄດ້ ຈຶ່ງບໍ່ຢູ່ໃນລາຍຊື່ນີ້` : undefined}
        action={
          <div className="flex flex-wrap gap-2">
            {segment ? <button type="button" onClick={() => onSegmentChange(null)} className="rounded-lg px-3 py-2 text-sm font-bold text-sky-700">ເບິ່ງທຸກກຸ່ມ</button> : null}
            <select aria-label="ຮຽງລຳດັບລູກຄ້າ" value={sort} onChange={(event) => { setSort(event.target.value as SortKey); setPage(0); }} className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900">
              {(Object.keys(SORTS) as SortKey[]).map((key) => <option key={key} value={key}>{SORTS[key].label}</option>)}
            </select>
            <button type="button" onClick={exportCustomers} disabled={!visible.length} className="inline-flex items-center gap-2 rounded-lg bg-sky-600 px-3 py-2 text-sm font-bold text-white hover:bg-sky-700 disabled:opacity-50"><Download size={16} /> ດາວໂຫຼດລາຍຊື່</button>
          </div>
        }>
        {visible.length ? (
          <>
            <div className="relative overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="border-y border-slate-100 bg-slate-50 text-xs text-slate-600">
                  <tr>
                    <th className="px-4 py-3 text-left font-bold">ລູກຄ້າ</th><th className="p-3 text-left font-bold">ກຸ່ມ</th><th className="p-3 text-left font-bold">ແຂວງຫຼ້າສຸດ</th><th className="p-3 text-left font-bold">ງານທີ່ສັ່ງຫຼາຍ</th>
                    <th className="p-3 text-right font-bold">ອໍເດີ</th><th className="p-3 text-right font-bold">ເສື້ອ</th><th className="p-3 text-right font-bold">ຍອດຊື້ (ກີບ)</th><th className="p-3 text-right font-bold">ອໍເດີຫຼ້າສຸດ</th><th className="px-4 py-3"><span className="sr-only">ຕິດຕໍ່</span></th>
                  </tr>
                </thead>
                <tbody className="text-slate-700">
                  {visible.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE).map((customer) => {
                    const link = getWhatsAppLink(customer.contact);
                    return (
                      <tr key={customer.contact} className="border-b border-slate-100 hover:bg-slate-50">
                        <td className="whitespace-nowrap px-4 py-3"><div className="font-bold tabular-nums text-slate-900">{formatPhone(customer.contact)}</div>{customer.receiverName ? <div className="text-xs text-slate-500">ຜູ້ຮັບ: {customer.receiverName}</div> : null}</td>
                        <td className="p-3"><span className={`inline-flex whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-bold ${SEGMENTS[customer.segment].style}`}>{SEGMENTS[customer.segment].label}</span></td>
                        <td className="min-w-32 p-3">{customer.province}</td>
                        <td className="min-w-32 p-3">{getOrderWorkCategoryLabel(customer.topCategory)}</td>
                        <td className="p-3 text-right tabular-nums">{customer.orders.toLocaleString("en-US")}</td>
                        <td className="p-3 text-right tabular-nums">{customer.shirts.toLocaleString("en-US")}</td>
                        <td className="p-3 text-right font-bold tabular-nums text-slate-900">{customer.sales.toLocaleString("en-US")}</td>
                        <td className="whitespace-nowrap p-3 text-right tabular-nums"><div>{customer.lastDate}</div><div className="text-xs text-slate-500">{customer.daysSince.toLocaleString("en-US")} ວັນກ່ອນ</div></td>
                        <td className="px-4 py-3 text-right">{link ? <a href={link} target="_blank" rel="noreferrer" aria-label={`ທັກ WhatsApp ${formatPhone(customer.contact)}`} className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-bold text-emerald-700 hover:bg-emerald-50"><MessageCircle size={14} /> WhatsApp</a> : null}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <Pager page={page} total={visible.length} onChange={setPage} />
          </>
        ) : <EmptyState>ບໍ່ມີລູກຄ້າໃນກຸ່ມນີ້</EmptyState>}
      </Card>
    </div>
  );
}
