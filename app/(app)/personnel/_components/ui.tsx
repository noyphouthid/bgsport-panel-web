"use client";

import Link from "next/link";
import { useCallback, useEffect, useState, type ReactNode } from "react";
import { ArrowLeft, Plus } from "lucide-react";
import { authenticatedFetch } from "@/lib/authenticated-fetch";
import { formatAmount } from "@/lib/personnel";

export const controlClass = "w-full min-h-11 rounded-xl border border-[var(--theme-border)] bg-[var(--theme-surface-strong)] px-3 py-2.5 text-sm text-[var(--theme-foreground)] outline-none focus:border-emerald-500 focus:ring-4 focus:ring-emerald-100 disabled:opacity-60";
export const cardClass = "overflow-hidden rounded-2xl border border-[var(--theme-border)] bg-[var(--theme-surface-strong)]";
export const primaryClass = "inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 text-sm font-bold text-white transition hover:bg-emerald-700 disabled:opacity-50";
export const secondaryClass = "inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-[var(--theme-border)] bg-[var(--theme-surface-strong)] px-4 text-sm font-bold disabled:opacity-50";
export const thClass = "px-4 py-3 text-left font-semibold";
export const tdClass = "px-4 py-3";

export async function requestJson<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await authenticatedFetch(url, init);
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error((body as { error?: string }).error || "ເກີດຂໍ້ຜິດພາດ");
  return body as T;
}

export const sendJson = <T,>(url: string, method: "POST" | "PATCH", body: unknown) =>
  requestJson<T>(url, { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });

export const errorText = (error: unknown) => (error instanceof Error ? error.message : "ເກີດຂໍ້ຜິດພາດ");

export function useLoad<T>(url: string) {
  const [version, setVersion] = useState(0);
  const [state, setState] = useState<{ version: number; data?: T; error?: string } | null>(null);
  useEffect(() => {
    let active = true;
    requestJson<T>(url).then(
      (data) => { if (active) setState({ version, data }); },
      (error) => { if (active) setState({ version, error: errorText(error) }); },
    );
    return () => { active = false; };
  }, [url, version]);
  const reload = useCallback(() => setVersion((current) => current + 1), []);
  const current = state?.version === version ? state : null;
  return { data: current?.data, error: current?.error, loading: !current, reload };
}

export function PageHeader({ title, note, back, addHref, addLabel }: { title: string; note?: string; back?: string; addHref?: string; addLabel?: string }) {
  return (
    <header className="flex flex-wrap items-center justify-between gap-4">
      <div>
        {back && <Link href={back} className="mb-1 inline-flex items-center gap-1 text-sm font-bold text-emerald-700 hover:underline"><ArrowLeft size={16} />ກັບໄປລາຍການ</Link>}
        <h1 className="text-2xl font-bold">{title}</h1>
        {note && <p className="mt-1 text-sm text-slate-500">{note}</p>}
      </div>
      {addHref && <Link href={addHref} className={primaryClass}><Plus size={16} />{addLabel}</Link>}
    </header>
  );
}

export function LoadState({ loading, error, onRetry }: { loading: boolean; error?: string; onRetry: () => void }) {
  if (loading) return <p role="status" className="text-sm text-slate-500">ກຳລັງໂຫຼດ…</p>;
  if (!error) return null;
  return <div role="alert" className="rounded-xl border border-rose-300 bg-rose-50 p-4 text-sm font-semibold text-rose-700">{error}<button type="button" onClick={onRetry} className="ml-3 underline">ລອງໃໝ່</button></div>;
}

export function Card({ title, right, children }: { title: string; right?: ReactNode; children: ReactNode }) {
  return (
    <section className={cardClass}>
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--theme-border)] px-5 py-4">
        <h2 className="text-lg font-bold">{title}</h2>{right}
      </div>
      <div className="p-5">{children}</div>
    </section>
  );
}

export const FormGrid = ({ children }: { children: ReactNode }) => <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">{children}</div>;

export function Field({ label, required, children }: { label: string; required?: boolean; children: ReactNode }) {
  return <label className="block text-sm font-semibold"><span className="mb-1.5 block">{label}{required && <span className="text-rose-600"> *</span>}</span>{children}</label>;
}

export function AmountInput({ value, onChange, label }: { value: number; onChange: (value: number) => void; label?: string }) {
  // Raw digits while typing, grouped digits otherwise.
  const [typing, setTyping] = useState<string | null>(null);
  return (
    <input inputMode="decimal" aria-label={label} value={typing ?? (value ? formatAmount(value) : "")} placeholder="0"
      onFocus={() => setTyping(value ? String(value) : "")} onBlur={() => setTyping(null)}
      onChange={(event) => {
        const next = event.target.value.replaceAll(",", "").trim();
        if (!/^\d*(\.\d{0,2})?$/.test(next)) return;
        setTyping(next);
        onChange(Number(next) || 0);
      }}
      className={`${controlClass} text-right tabular-nums`} />
  );
}

export function Segmented<T extends string>({ label, value, options, onChange, required }: { label: string; value: T | null; options: readonly { value: T; label: string }[]; onChange: (value: T) => void; required?: boolean }) {
  return (
    <div role="group" aria-label={label} className="text-sm font-semibold">
      <span className="mb-1.5 block">{label}{required && <span className="text-rose-600"> *</span>}</span>
      <div className="inline-flex max-w-full flex-wrap overflow-hidden rounded-xl border border-[var(--theme-border)]">
        {options.map((option) => (
          <button key={option.value} type="button" aria-pressed={value === option.value} onClick={() => onChange(option.value)}
            className={`min-h-[42px] px-4 font-bold ${value === option.value ? "bg-emerald-600 text-white" : "hover:bg-slate-100"}`}>{option.label}</button>
        ))}
      </div>
    </div>
  );
}

export const ActiveToggle = ({ value, onChange }: { value: boolean; onChange: (value: boolean) => void }) => (
  <Segmented label="ສະຖານະ" value={value ? "on" : "off"} options={[{ value: "on", label: "ເປີດໃຊ້ງານ" }, { value: "off", label: "ປິດໃຊ້ງານ" }]} onChange={(next) => onChange(next === "on")} />
);

const TONES = {
  green: "bg-emerald-100 text-emerald-800", gray: "bg-slate-100 text-slate-600", sky: "bg-sky-100 text-sky-800",
  rose: "bg-rose-100 text-rose-800", amber: "bg-amber-100 text-amber-800",
};
export const Tag = ({ tone, children }: { tone: keyof typeof TONES; children: ReactNode }) => (
  <span className={`inline-block whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-bold ${TONES[tone]}`}>{children}</span>
);
export const ActiveTag = ({ active }: { active: boolean }) => <Tag tone={active ? "green" : "gray"}>{active ? "ເປີດໃຊ້ງານ" : "ປິດໃຊ້ງານ"}</Tag>;

export type StatusFilter = "active" | "inactive" | "all";
export const matchesStatus = (active: boolean, filter: StatusFilter) => filter === "all" || active === (filter === "active");

export function SearchBar({ search, onSearch, placeholder, status, onStatus, children }: { search: string; onSearch: (value: string) => void; placeholder: string; status: StatusFilter; onStatus: (value: StatusFilter) => void; children?: ReactNode }) {
  return (
    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
      <Field label="ຄົ້ນຫາ"><input type="search" value={search} onChange={(event) => onSearch(event.target.value)} placeholder={placeholder} className={controlClass} /></Field>
      {children}
      <Field label="ສະຖານະ">
        <select value={status} onChange={(event) => onStatus(event.target.value as StatusFilter)} className={controlClass}>
          <option value="active">ເປີດໃຊ້ງານ</option><option value="inactive">ປິດໃຊ້ງານ</option><option value="all">ທັງໝົດ</option>
        </select>
      </Field>
    </div>
  );
}
