import { useMemo, useState } from "react";
import { UNKNOWN_LOCATION, buildDeliveryMarketingSummary } from "@/lib/customer-delivery-marketing";
import { buildMatrix, type MatrixMetric, type SegmentRow } from "@/lib/customer-segments";
import { getOrderWorkCategoryLabel } from "@/lib/order-work-category";
import { LaosCustomerMap } from "./laos-customer-map";
import { Card, EmptyState, MatrixTable, MetricSwitch, formatPercent } from "./ui";

type Summary = ReturnType<typeof buildDeliveryMarketingSummary>;

export function getDistrictLabel(row: Summary["districts"][number]) {
  return row.isStorePickup ? "ຮັບໜ້າຮ້ານ (ບໍ່ລະບຸເມືອງ)" : row.district || UNKNOWN_LOCATION;
}

export function AreaPanel({ rows, summary, periodLabel, onProvinceFilter }: { rows: readonly SegmentRow[]; summary: Summary; periodLabel: string; onProvinceFilter: (province: string) => void }) {
  const [metric, setMetric] = useState<MatrixMetric>("orders");
  const matrix = useMemo(() => buildMatrix(rows, (row) => row.market_province, (row) => row.work_category || ""), [rows]);
  return (
    <div className="space-y-4">
      <LaosCustomerMap rows={rows} onProvinceFilter={onProvinceFilter} periodLabel={periodLabel} />
      <Card flush title="ແຂວງ × ປະເພດງານ" note="ແຕ່ລະແຂວງນິຍົມສັ່ງງານແບບໃດ. ສີເຂັ້ມ = ຫຼາຍ" action={<MetricSwitch value={metric} onChange={setMetric} />}>
        <MatrixTable matrix={matrix} metric={metric} rowHeader="ແຂວງ" getRowLabel={(key) => key} getColumnLabel={getOrderWorkCategoryLabel} />
      </Card>
      <Card flush title={`ອັນດັບເມືອງ (${summary.districts.length.toLocaleString("en-US")})`} note="ອີງບ່ອນສົ່ງຂອງຂົນສົ່ງ; ຮັບໜ້າຮ້ານນັບເປັນນະຄອນຫຼວງວຽງຈັນ">
        {summary.districts.length ? (
          <div className="max-h-[480px] overflow-auto">
            <table className="w-full text-sm">
              <thead className="sticky top-0 bg-white text-xs text-slate-600"><tr className="border-y border-slate-100"><th className="px-4 py-3 text-left font-bold">ເມືອງ</th><th className="p-3 text-left font-bold">ແຂວງ</th><th className="p-3 text-right font-bold">ອໍເດີ</th><th className="p-3 text-right font-bold">ສ່ວນແບ່ງ</th><th className="p-3 text-right font-bold">ເສື້ອ</th><th className="px-4 py-3 text-right font-bold">ຍອດຂາຍ (ກີບ)</th></tr></thead>
              <tbody className="text-slate-700">
                {summary.districts.map((row, index) => (
                  <tr key={JSON.stringify([row.province, row.district, row.isStorePickup])} className="border-b border-slate-100">
                    <td className="px-4 py-3 font-bold text-slate-900">{index + 1}. {getDistrictLabel(row)}</td><td className="p-3">{row.province}</td>
                    <td className="p-3 text-right tabular-nums">{row.orders.toLocaleString("en-US")}</td><td className="p-3 text-right tabular-nums">{formatPercent(row.orders / summary.totals.orders)}</td>
                    <td className="p-3 text-right tabular-nums">{row.shirts.toLocaleString("en-US")}</td><td className="px-4 py-3 text-right font-bold tabular-nums text-slate-900">{row.sales.toLocaleString("en-US")}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : <EmptyState />}
      </Card>
    </div>
  );
}
