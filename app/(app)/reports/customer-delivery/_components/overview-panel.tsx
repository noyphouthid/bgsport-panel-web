import { useMemo, useState } from "react";
import { ArrowRight } from "lucide-react";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { UNKNOWN_LOCATION } from "@/lib/customer-delivery-marketing";
import { buildDeliveryTrend, buildMatrix, buildPeriodTotals, type CustomerProfile, type MatrixMetric, type SegmentRow } from "@/lib/customer-segments";
import { getOrderWorkCategoryLabel } from "@/lib/order-work-category";
import { BarList, Card, DATA_COLOR, EmptyState, MatrixTable, MetricSwitch, Segmented, formatCompact, formatPercent } from "./ui";

type Totals = ReturnType<typeof buildPeriodTotals>;
type TrendMetric = "orders" | "customers" | "sales";
const TREND_OPTIONS = [{ value: "orders", label: "ອໍເດີ" }, { value: "customers", label: "ລູກຄ້າ" }, { value: "sales", label: "ຍອດຂາຍ" }] as const;
const AXIS_TICK = { fontSize: 11, fill: "var(--app-sidebar-muted)" };

function Delta({ current, previous }: { current: number; previous: number | null }) {
  if (previous === null) return null;
  if (!previous) return <div className="mt-1 text-xs text-slate-500">ໄລຍະກ່ອນ: 0</div>;
  const change = Math.round(((current - previous) / previous) * 100);
  return (
    <div className={`mt-1 text-xs font-bold ${change > 0 ? "text-emerald-700" : change < 0 ? "text-rose-700" : "text-slate-500"}`}>
      {change > 0 ? "▲ +" : change < 0 ? "▼ " : ""}{change.toLocaleString("en-US")}%
    </div>
  );
}

export function OverviewPanel({ rows, profiles, previousRows, previousLabel, dateBasis, fromDate, toDate, followUpCount, onOpenFollowUp, onOpenArea }: {
  rows: readonly SegmentRow[];
  profiles: readonly CustomerProfile[];
  /** null when there is no comparable earlier period */
  previousRows: readonly SegmentRow[] | null;
  previousLabel: string;
  dateBasis: "delivery" | "order";
  fromDate: string;
  toDate: string;
  followUpCount: number;
  onOpenFollowUp: () => void;
  onOpenArea: () => void;
}) {
  const [trendMetric, setTrendMetric] = useState<TrendMetric>("orders");
  const [metric, setMetric] = useState<MatrixMetric>("orders");
  const totals = useMemo(() => buildPeriodTotals(rows, profiles), [profiles, rows]);
  const previous = useMemo<Totals | null>(() => (previousRows ? buildPeriodTotals(previousRows, profiles) : null), [previousRows, profiles]);
  const trend = useMemo(() => buildDeliveryTrend(rows, dateBasis, fromDate, toDate), [dateBasis, fromDate, rows, toDate]);
  const seasons = useMemo(() => {
    const matrix = buildMatrix(rows, (row) => row.work_category || "", (row) => row.order_date?.slice(0, 7) || UNKNOWN_LOCATION);
    return { ...matrix, columns: [...matrix.columns].sort((a, b) => a.key.localeCompare(b.key)) };
  }, [rows]);
  const topProvince = useMemo(() => buildMatrix(rows, (row) => row.market_province, () => "all").rows.find((row) => row.key !== UNKNOWN_LOCATION), [rows]);
  const topCategory = seasons.rows.find((row) => row.key);

  if (!totals.orders) return <div className="rounded-2xl border border-slate-200 bg-white"><EmptyState /></div>;

  const tiles = [
    { label: "ລູກຄ້າ (ເບີບໍ່ຊ້ຳ)", value: totals.customers, previous: previous?.customers },
    { label: "ອໍເດີສົ່ງມອບແລ້ວ", value: totals.orders, previous: previous?.orders },
    { label: "ເສື້ອ (ລວມແຖມ)", value: totals.shirts, previous: previous?.shirts },
    { label: "ຍອດຂາຍ (ກີບ)", value: totals.sales, previous: previous?.sales },
    { label: "ສະເລ່ຍຕໍ່ອໍເດີ (ກີບ)", value: totals.averageOrder, previous: previous?.averageOrder },
  ];

  return (
    <div className="space-y-4">
      <div>
        <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
          {tiles.map((tile) => (
            <div key={tile.label} title={Math.round(tile.value).toLocaleString("en-US")} className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
              <div className="text-xs text-slate-500">{tile.label}</div>
              <div className="mt-1 text-2xl font-bold text-slate-900">{formatCompact(tile.value)}</div>
              <Delta current={tile.value} previous={tile.previous ?? null} />
            </div>
          ))}
          <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
            <div className="text-xs text-slate-500">ລູກຄ້າເກົ່າກັບມາຊື້</div>
            <div className="mt-1 text-2xl font-bold text-slate-900">{formatPercent(totals.returningShare)}</div>
            <div className="mt-1 text-xs text-slate-500">ເກົ່າ {totals.returningCustomers.toLocaleString("en-US")} • ໃໝ່ {totals.newCustomers.toLocaleString("en-US")}</div>
          </div>
        </div>
        <p className="mt-2 text-xs text-slate-500">
          {previous ? `% ທຽບກັບ ${previousLabel}. ` : "ບໍ່ມີໄລຍະກ່ອນໜ້າທີ່ທຽບໄດ້. "}
          {dateBasis === "order" ? "ອໍເດີທີ່ຍັງບໍ່ທັນສົ່ງມອບບໍ່ຖືກນັບ, ໄລຍະຫຼ້າສຸດຈຶ່ງອາດຕ່ຳກວ່າຄວາມຈິງ." : ""}
        </p>
      </div>

      <div className="grid gap-4 xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <Card title={trend.unit === "day" ? "ແນວໂນ້ມລາຍວັນ" : "ແນວໂນ້ມລາຍເດືອນ"} note={dateBasis === "order" ? "ຕາມວັນທີອໍເດີ" : "ຕາມວັນທີນັດສົ່ງ"} action={<Segmented label="ຕົວເລກໃນກຣາຟ" value={trendMetric} options={TREND_OPTIONS} onChange={setTrendMetric} />}>
          <div className="h-80">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={trend.points} margin={{ top: 8, right: 4, left: 0, bottom: 0 }}>
                <CartesianGrid vertical={false} stroke="var(--border)" />
                <XAxis dataKey="key" tickLine={false} axisLine={{ stroke: "var(--border)" }} tick={AXIS_TICK} minTickGap={16}
                  tickFormatter={(key: string) => (trend.unit === "day" ? `${key.slice(8)}/${key.slice(5, 7)}` : `${key.slice(5)}/${key.slice(0, 4)}`)} />
                <YAxis width={64} tickLine={false} axisLine={false} tick={AXIS_TICK} allowDecimals={false} tickFormatter={(value: number) => formatCompact(value)} />
                <Tooltip cursor={{ fill: "var(--border)" }} content={({ active, payload }) => {
                  const point = payload?.[0]?.payload as (typeof trend.points)[number] | undefined;
                  if (!active || !point) return null;
                  return (
                    <div className="rounded-lg border border-slate-200 bg-white p-3 text-xs text-slate-700 shadow-lg">
                      <div className="font-bold text-slate-900">{point.key}</div>
                      <div className="mt-1">ອໍເດີ: <b>{point.orders.toLocaleString("en-US")}</b></div>
                      <div>ລູກຄ້າ: <b>{point.customers.toLocaleString("en-US")}</b></div>
                      <div>ຍອດຂາຍ: <b>{point.sales.toLocaleString("en-US")}</b> ກີບ</div>
                    </div>
                  );
                }} />
                <Bar dataKey={trendMetric} fill={DATA_COLOR} radius={[4, 4, 0, 0]} maxBarSize={24} isAnimationActive={false} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Card>
        <Card title="ປະເພດງານທີ່ລູກຄ້າສັ່ງ" note="ຈຳນວນອໍເດີ ແລະ ສ່ວນແບ່ງ">
          <BarList items={seasons.rows.map((row) => ({ key: row.key, label: getOrderWorkCategoryLabel(row.key), value: row.total.orders, detail: formatPercent(row.total.orders / totals.orders) }))} />
        </Card>
      </div>

      <div className="grid gap-3 md:grid-cols-3">
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
          <div className="text-xs text-slate-500">ປະເພດງານນຳໜ້າ</div>
          <div className="mt-1 font-bold text-slate-900">{topCategory ? getOrderWorkCategoryLabel(topCategory.key) : UNKNOWN_LOCATION}</div>
          {topCategory ? <div className="mt-1 text-sm text-slate-600">{topCategory.total.orders.toLocaleString("en-US")} ອໍເດີ • {formatCompact(topCategory.total.sales)} ກີບ</div> : null}
        </div>
        <button type="button" onClick={onOpenArea} className="flex items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-4 text-left shadow-sm hover:bg-slate-50">
          <span>
            <span className="block text-xs text-slate-500">ພື້ນທີ່ນຳໜ້າ</span>
            <span className="mt-1 block font-bold text-slate-900">{topProvince?.key ?? UNKNOWN_LOCATION}</span>
            {topProvince ? <span className="mt-1 block text-sm text-slate-600">{topProvince.total.orders.toLocaleString("en-US")} ອໍເດີ • {formatPercent(topProvince.total.orders / totals.orders)} ຂອງທັງໝົດ</span> : null}
          </span>
          <ArrowRight size={18} className="shrink-0 text-slate-500" />
        </button>
        <button type="button" onClick={onOpenFollowUp} className="flex items-center justify-between gap-3 rounded-2xl border border-amber-200 bg-amber-50 p-4 text-left shadow-sm">
          <span>
            <span className="block text-xs text-amber-800">ລູກຄ້າຄວນຕິດຕາມ</span>
            <span className="mt-1 block font-bold text-slate-900">{followUpCount.toLocaleString("en-US")} ຄົນ</span>
            <span className="mt-1 block text-sm text-slate-600">ບໍ່ໄດ້ສັ່ງມາ 91–180 ວັນ, ເປີດລາຍຊື່ເພື່ອທັກຫາ</span>
          </span>
          <ArrowRight size={18} className="shrink-0 text-amber-800" />
        </button>
      </div>

      <Card flush title="ປະເພດງານ × ເດືອນອໍເດີ" note="ສີເຂັ້ມ = ຫຼາຍ. ໃຊ້ເບິ່ງລະດູການກ່ອນວາງແຜນໂປຣໂມຊັນ; ເລືອກ “ປີນີ້” ເພື່ອເຫັນຫຼາຍເດືອນ" action={<MetricSwitch value={metric} onChange={setMetric} />}>
        <MatrixTable matrix={seasons} metric={metric} rowHeader="ປະເພດງານ" getRowLabel={getOrderWorkCategoryLabel} getColumnLabel={(key) => key} />
      </Card>
    </div>
  );
}
