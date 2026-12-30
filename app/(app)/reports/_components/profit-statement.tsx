import { Fragment, type ReactNode } from "react";
import { cardClass } from "../../personnel/_components/ui";

export function formatMoney(value: number) {
  return `₭ ${Number(value || 0).toLocaleString("en-US")}`;
}

type Figure = { label: string; value: number; note?: ReactNode };

/** Reads as a sum: first figure − second figure = result, with supporting numbers underneath. */
export function ProfitStatement({ title, terms, result, stats, footnote }: {
  title: string;
  terms: readonly [Figure, Figure];
  result: Figure;
  stats: ReadonlyArray<{ label: string; value: string; note?: string; alert?: boolean }>;
  footnote?: string;
}) {
  return (
    <section aria-label={title} className={cardClass}>
      <div className="grid items-stretch xl:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)_auto_minmax(0,1.2fr)]">
        {terms.map((term, index) => (
          <Fragment key={term.label}>
            <div className="border-b border-slate-100 p-5 xl:border-b-0">
              <div className="text-sm text-slate-500">{term.label}</div>
              <div className="mt-1 text-2xl font-bold tabular-nums text-slate-900">
                {index ? <span aria-hidden="true" className="text-slate-400 xl:hidden">− </span> : null}{formatMoney(term.value)}
              </div>
              {term.note ? <div className="mt-1 text-xs text-slate-500">{term.note}</div> : null}
            </div>
            <span aria-hidden="true" className="hidden self-center px-1 text-2xl text-slate-400 xl:block">{index ? "=" : "−"}</span>
          </Fragment>
        ))}
        <div className={`p-5 xl:ml-4 ${result.value < 0 ? "bg-rose-50" : "bg-emerald-50"}`}>
          <div className="text-sm font-semibold text-slate-700">{result.label}</div>
          <div className={`mt-1 text-3xl font-bold tabular-nums ${result.value < 0 ? "text-rose-700" : "text-emerald-700"}`}>{formatMoney(result.value)}</div>
          {result.note ? <div className="mt-1 text-xs text-slate-600">{result.note}</div> : null}
        </div>
      </div>
      <dl className="grid grid-cols-2 gap-x-5 gap-y-4 border-t border-slate-100 px-5 py-4 lg:grid-cols-4">
        {stats.map((stat) => (
          <div key={stat.label} className="min-w-0">
            <dt className="text-xs text-slate-500">{stat.label}</dt>
            <dd className={`mt-0.5 break-words font-bold tabular-nums ${stat.alert ? "text-rose-700" : "text-slate-900"}`}>{stat.value}</dd>
            {stat.note ? <dd className="text-xs text-slate-500">{stat.note}</dd> : null}
          </div>
        ))}
      </dl>
      {footnote ? <p className="border-t border-slate-100 px-5 py-3 text-xs text-slate-500">{footnote}</p> : null}
    </section>
  );
}

export function Notice({ tone, children }: { tone: "error" | "warning"; children: ReactNode }) {
  return (
    <div role={tone === "error" ? "alert" : "status"}
      className={`rounded-xl border p-4 text-sm font-semibold ${tone === "error" ? "border-rose-200 bg-rose-50 text-rose-700" : "border-amber-200 bg-amber-50 text-amber-800"}`}>
      {children}
    </div>
  );
}
