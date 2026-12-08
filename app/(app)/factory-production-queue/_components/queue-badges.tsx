import { parseOrderCode } from "@/lib/order-code";

export function OrderTypeBadge({ orderCode }: { orderCode: string | null | undefined }) {
  const { orderType } = parseOrderCode(orderCode || "");
  const style = /^(PK|MK)/.test(orderType) ? "border-violet-200 bg-violet-100 text-violet-800"
    : /^(PM|MM)/.test(orderType) ? "border-amber-200 bg-amber-100 text-amber-900"
    : "border-slate-200 bg-slate-100 text-slate-800";
  return <span className={`inline-flex rounded-full border px-3 py-1 text-xs font-black ${style}`}>{orderType || "-"}</span>;
}

// daysOverdue: whole days past the production send date; 0 = due today, negative = still ahead.
export function DueBadge({ daysOverdue }: { daysOverdue: number | null }) {
  if (daysOverdue === null || daysOverdue < 0) return null;
  return daysOverdue > 0
    ? <span className="inline-flex whitespace-nowrap rounded-full bg-rose-100 px-2 py-0.5 text-xs font-black text-rose-700">ເລີຍກຳນົດ {daysOverdue} ມື້</span>
    : <span className="inline-flex whitespace-nowrap rounded-full bg-amber-100 px-2 py-0.5 text-xs font-black text-amber-800">ຕ້ອງສົ່ງມື້ນີ້</span>;
}

export function UrgentBadge() {
  return <span className="inline-flex whitespace-nowrap rounded-full border border-rose-200 bg-rose-100 px-3 py-1 text-xs font-black text-rose-700">ງານດ່ວນ</span>;
}
