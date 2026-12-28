import type { ReactNode } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import type { Matrix, MatrixMetric } from "@/lib/customer-segments";

export const PAGE_SIZE = 25;
export const DATA_COLOR = "var(--color-sky-500)";

export const METRIC_LABELS: Record<MatrixMetric, string> = { orders: "ອໍເດີ", shirts: "ເສື້ອ", sales: "ຍອດຂາຍ" };
const METRIC_OPTIONS = (Object.keys(METRIC_LABELS) as MatrixMetric[]).map((value) => ({ value, label: METRIC_LABELS[value] }));

/** 12.5 ລ້ານ / 1.25 ຕື້; full numbers stay available in titles and tables. */
export function formatCompact(value: number) {
  if (value >= 1e9) return `${(value / 1e9).toLocaleString("en-US", { maximumFractionDigits: 2 })} ຕື້`;
  if (value >= 1e6) return `${(value / 1e6).toLocaleString("en-US", { maximumFractionDigits: 1 })} ລ້ານ`;
  return Math.round(value).toLocaleString("en-US");
}

export function formatPercent(value: number) {
  return `${(value * 100).toLocaleString("en-US", { maximumFractionDigits: 0 })}%`;
}

export function Card({ title, note, action, children, flush }: { title: string; note?: string; action?: ReactNode; children: ReactNode; flush?: boolean }) {
  return (
    <section aria-label={title} className="min-w-0 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
      <div className="flex flex-wrap items-start justify-between gap-3 px-4 pt-4">
        <div className="min-w-0">
          <h2 className="text-base font-bold text-slate-900">{title}</h2>
          {note ? <p className="mt-0.5 text-xs text-slate-500">{note}</p> : null}
        </div>
        {action}
      </div>
      <div className={flush ? "mt-3" : "p-4"}>{children}</div>
    </section>
  );
}

export function Segmented<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: ReadonlyArray<{ value: T; label: string }>; onChange: (value: T) => void }) {
  return (
    <div role="group" aria-label={label} className="flex shrink-0 rounded-lg border border-slate-200 bg-white p-0.5">
      {options.map((option) => (
        <button key={option.value} type="button" aria-pressed={value === option.value} onClick={() => onChange(option.value)}
          className={`rounded-md px-2.5 py-1 text-xs font-bold ${value === option.value ? "bg-sky-600 text-white" : "text-slate-600 hover:bg-slate-50"}`}>
          {option.label}
        </button>
      ))}
    </div>
  );
}

export function MetricSwitch({ value, onChange }: { value: MatrixMetric; onChange: (value: MatrixMetric) => void }) {
  return <Segmented label="ຕົວເລກທີ່ສະແດງ" value={value} options={METRIC_OPTIONS} onChange={onChange} />;
}

export function EmptyState({ children = "ບໍ່ມີອໍເດີສົ່ງມອບແລ້ວຕາມຕົວກອງນີ້" }: { children?: ReactNode }) {
  return <div className="px-4 py-10 text-center text-sm text-slate-500">{children}</div>;
}

export function BarList({ items, format = formatCompact }: { items: ReadonlyArray<{ key: string; label: string; value: number; detail?: string }>; format?: (value: number) => string }) {
  const max = Math.max(0, ...items.map((item) => item.value));
  return (
    <ul className="space-y-3">
      {items.map((item) => (
        <li key={item.key} title={`${item.label}: ${item.value.toLocaleString("en-US")}`}>
          <div className="flex items-baseline justify-between gap-3 text-sm">
            <span className="min-w-0 truncate text-slate-700">{item.label}</span>
            <span className="shrink-0 font-bold tabular-nums text-slate-900">{format(item.value)}{item.detail ? <span className="ml-1.5 text-xs font-normal text-slate-500">{item.detail}</span> : null}</span>
          </div>
          <div className="mt-1 h-2 rounded-r bg-slate-100"><div className="h-full rounded-r" style={{ width: `${max ? (item.value / max) * 100 : 0}%`, backgroundColor: DATA_COLOR }} /></div>
        </li>
      ))}
    </ul>
  );
}

/** Table whose cells are shaded by size, so the strongest combinations stand out. */
export function MatrixTable({ matrix, metric, rowHeader, getRowLabel, getColumnLabel }: {
  matrix: Matrix;
  metric: MatrixMetric;
  rowHeader: string;
  getRowLabel: (key: string) => string;
  getColumnLabel: (key: string) => string;
}) {
  const max = Math.max(0, ...matrix.rows.flatMap((row) => Object.values(row.values).map((cell) => cell[metric])));
  if (!matrix.rows.length) return <EmptyState />;
  return (
    <div className="max-h-[520px] overflow-auto">
      <table className="w-full border-separate border-spacing-0.5 px-3 pb-3 text-sm">
        <thead>
          <tr className="text-xs text-slate-500">
            <th scope="col" className="sticky left-0 top-0 z-20 bg-white p-2 text-left font-bold">{rowHeader}</th>
            {matrix.columns.map((column) => <th key={column.key} scope="col" className="sticky top-0 z-10 min-w-20 bg-white p-2 text-right align-bottom font-bold">{getColumnLabel(column.key)}</th>)}
            <th scope="col" className="sticky top-0 z-10 bg-white p-2 text-right align-bottom font-bold">ລວມ</th>
          </tr>
        </thead>
        <tbody>
          {matrix.rows.map((row) => (
            <tr key={row.key}>
              <th scope="row" className="sticky left-0 z-10 min-w-36 bg-white p-2 text-left font-medium text-slate-700">{getRowLabel(row.key)}</th>
              {matrix.columns.map((column) => {
                const value = row.values[column.key]?.[metric] ?? 0;
                return (
                  <td key={column.key} title={`${getRowLabel(row.key)} • ${getColumnLabel(column.key)}: ${value.toLocaleString("en-US")} ${METRIC_LABELS[metric]}`}
                    className={`whitespace-nowrap rounded p-2 text-right tabular-nums ${value ? "text-slate-900" : "text-slate-400"}`}
                    style={value ? { backgroundColor: `color-mix(in srgb, ${DATA_COLOR} ${Math.round(8 + (value / max) * 42)}%, transparent)` } : undefined}>
                    {value ? formatCompact(value) : "–"}
                  </td>
                );
              })}
              <td className="whitespace-nowrap p-2 text-right font-bold tabular-nums text-slate-900">{formatCompact(row.total[metric])}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function Pager({ page, total, onChange }: { page: number; total: number; onChange: (page: number) => void }) {
  if (!total) return null;
  const pages = Math.ceil(total / PAGE_SIZE);
  const button = "rounded-lg border border-slate-200 bg-white p-1.5 text-slate-700 hover:bg-slate-50 disabled:opacity-40";
  return (
    <div className="flex items-center justify-between gap-3 border-t border-slate-100 px-4 py-3 text-xs text-slate-500">
      <span className="tabular-nums">{(page * PAGE_SIZE + 1).toLocaleString("en-US")}–{Math.min(total, (page + 1) * PAGE_SIZE).toLocaleString("en-US")} ຈາກ {total.toLocaleString("en-US")}</span>
      <div className="flex items-center gap-2">
        <button type="button" aria-label="ໜ້າກ່ອນ" disabled={page <= 0} onClick={() => onChange(page - 1)} className={button}><ChevronLeft size={16} /></button>
        <span className="tabular-nums">{page + 1} / {pages}</span>
        <button type="button" aria-label="ໜ້າຕໍ່ໄປ" disabled={page >= pages - 1} onClick={() => onChange(page + 1)} className={button}><ChevronRight size={16} /></button>
      </div>
    </div>
  );
}

/** Keeps the page valid when filters shrink the list. */
export function clampPage(page: number, total: number) {
  return Math.max(0, Math.min(page, Math.ceil(total / PAGE_SIZE) - 1));
}
