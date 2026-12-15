"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { FileDown, FileSpreadsheet, ImagePlus, LoaderCircle, Printer, ReceiptText, X } from "lucide-react";
import type { Sheet } from "@/lib/profit-split-export";
import { authenticatedFetch } from "@/lib/authenticated-fetch";
import { resizeImageFileToFit } from "@/lib/client-image";
import type { FundBalance, FundColor, ProfitFund, ProfitSplitMonth, ProfitSplitSettings } from "@/lib/profit-split";

export type FundWithHistory = ProfitFund & { has_history: boolean };
export type ProfitSplitData = { funds: FundWithHistory[]; settings: ProfitSplitSettings; months: ProfitSplitMonth[]; balances: FundBalance[] };

// Literal class names so Tailwind keeps them. Blue and emerald render green in
// this theme, so funds use colours that stay apart from the mint accent.
export const FUND_STYLES: Record<FundColor, { label: string; dot: string; chip: string; hex: string }> = {
  indigo: { label: "ຄາມ", dot: "bg-indigo-600", chip: "bg-indigo-50 text-indigo-800", hex: "#4338ca" },
  amber: { label: "ເຫຼືອງ", dot: "bg-amber-600", chip: "bg-amber-50 text-amber-800", hex: "#b45309" },
  sky: { label: "ຟ້າ", dot: "bg-sky-700", chip: "bg-sky-50 text-sky-800", hex: "#0369a1" },
  rose: { label: "ແດງ", dot: "bg-rose-700", chip: "bg-rose-50 text-rose-800", hex: "#be123c" },
  violet: { label: "ມ່ວງ", dot: "bg-violet-700", chip: "bg-violet-50 text-violet-800", hex: "#6d28d9" },
  orange: { label: "ສົ້ມ", dot: "bg-orange-600", chip: "bg-orange-50 text-orange-800", hex: "#ea580c" },
  slate: { label: "ເທົາ", dot: "bg-slate-600", chip: "bg-slate-100 text-slate-700", hex: "#535953" },
};

export function formatLak(value: number) {
  return `₭ ${Math.round(value || 0).toLocaleString("en-US")}`;
}

export function formatNumber(value: number) {
  return Math.round(value || 0).toLocaleString("en-US");
}

export function formatPercent(value: number) {
  return `${Number(value).toLocaleString("en-US", { maximumFractionDigits: 2 })}%`;
}

export function FundDot({ color }: { color: FundColor }) {
  return <span aria-hidden="true" className={`inline-block h-2.5 w-2.5 shrink-0 rounded-[3px] ${FUND_STYLES[color]?.dot ?? "bg-slate-500"}`} />;
}

export async function readJson<T>(response: Response): Promise<T> {
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error((body as { error?: string }).error || "ເກີດຂໍ້ຜິດພາດ");
  return body as T;
}

export function useProfitSplitData() {
  const [data, setData] = useState<ProfitSplitData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const reload = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setData(await readJson<ProfitSplitData>(await authenticatedFetch("/api/profit-split")));
    } catch (err) {
      setError(err instanceof Error ? err.message : "ໂຫຼດຂໍ້ມູນບໍ່ສຳເລັດ");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => void reload(), 0);
    return () => clearTimeout(timer);
  }, [reload]);

  return { data, loading, error, reload, setData };
}

export function PageHeader({ crumb, title, description, children }: { crumb?: string; title: string; description?: string; children?: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-4">
      <div>
        {crumb && (
          <p className="text-sm font-bold text-slate-500">
            <Link href="/profit-split" className="hover:text-slate-900">ແບ່ງກຳໄລ</Link> › {crumb}
          </p>
        )}
        <h1 className="text-2xl font-black text-slate-900">{title}</h1>
        {description && <p className="mt-1 text-sm text-slate-500">{description}</p>}
      </div>
      {children && <div className="flex flex-wrap gap-2">{children}</div>}
    </div>
  );
}

export const cardClass = "rounded-3xl border border-slate-100 bg-white p-5 shadow-sm";
export const secondaryButtonClass = "inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-black text-slate-700 hover:bg-slate-50 disabled:opacity-40";
export const primaryButtonClass = "inline-flex items-center gap-2 rounded-xl bg-green-300 px-4 py-2.5 text-sm font-black text-slate-950 hover:bg-green-400 disabled:opacity-40";

export const inputClass = "w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm font-bold text-slate-900 outline-none focus:border-slate-500 disabled:bg-slate-50";

export function todayInVientiane() {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Vientiane" }).format(new Date());
}

export function Modal({ title, labelId, onClose, children, wide = false }: { title: string; labelId: string; onClose: () => void; children: React.ReactNode; wide?: boolean }) {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => event.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/40 p-4 sm:items-center" onClick={onClose}>
      <div role="dialog" aria-modal="true" aria-labelledby={labelId} onClick={(event) => event.stopPropagation()}
        className={`flex max-h-[90vh] w-full flex-col overflow-hidden rounded-3xl bg-white shadow-xl ${wide ? "max-w-2xl" : "max-w-md"}`}>
        <div className="flex items-start justify-between gap-3 border-b border-slate-100 p-5">
          <h3 id={labelId} className="text-lg font-black text-slate-900">{title}</h3>
          <button type="button" onClick={onClose} aria-label="ປິດ" className="rounded-full p-1.5 text-slate-400 hover:bg-slate-100"><X size={18} /></button>
        </div>
        <div className="overflow-y-auto p-5">{children}</div>
      </div>
    </div>
  );
}

/** Picks a slip image, shrunk in the browser before it is sent. */
export function SlipInput({ file, onChange, disabled = false }: { file: File | null; onChange: (file: File | null) => void; disabled?: boolean }) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [preparing, setPreparing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [preview, setPreview] = useState<string | null>(null);

  useEffect(() => {
    if (!file) return;
    const url = URL.createObjectURL(file);
    const timer = setTimeout(() => setPreview(url), 0);
    return () => {
      clearTimeout(timer);
      URL.revokeObjectURL(url);
      setPreview(null);
    };
  }, [file]);

  const pick = async (picked: File | undefined) => {
    if (!picked) return;
    setError(null);
    setPreparing(true);
    try {
      const resized = await resizeImageFileToFit(picked, 1600, 1600);
      if (resized.file.size > 5 * 1024 * 1024) throw new Error("ຮູບໃຫຍ່ເກີນ 5 MB");
      onChange(resized.file);
    } catch (err) {
      setError(err instanceof Error && err.message.includes("MB") ? err.message : "ອ່ານຮູບບໍ່ໄດ້ ກະລຸນາເລືອກຮູບ JPG ຫຼື PNG");
    } finally {
      setPreparing(false);
      if (inputRef.current) inputRef.current.value = "";
    }
  };

  return (
    <div className="space-y-2">
      <input ref={inputRef} type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" id="slip-input" disabled={disabled}
        onChange={(event) => void pick(event.target.files?.[0])} />
      {file && preview ? (
        <div className="flex items-center gap-3 rounded-2xl border border-slate-200 p-2">
          {/* eslint-disable-next-line @next/next/no-img-element -- local object URL preview */}
          <img src={preview} alt="ສະລິບທີ່ເລືອກ" className="h-16 w-16 rounded-xl object-cover" />
          <span className="min-w-0 flex-1 truncate text-sm font-bold text-slate-700">{file.name}</span>
          <button type="button" onClick={() => onChange(null)} disabled={disabled} className="rounded-lg px-2 py-1 text-xs font-black text-rose-700 hover:bg-rose-50">ເອົາອອກ</button>
        </div>
      ) : (
        <label htmlFor="slip-input" className="flex cursor-pointer items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-slate-300 p-4 text-sm font-black text-slate-500 hover:border-slate-500 hover:text-slate-800">
          {preparing ? <LoaderCircle size={18} className="animate-spin" /> : <ImagePlus size={18} />} ແນບສະລິບ (ບໍ່ບັງຄັບ)
        </label>
      )}
      {error && <p role="alert" className="text-xs font-bold text-rose-700">{error}</p>}
    </div>
  );
}

/** Button that opens a stored slip through a short-lived link. */
export function SlipButton({ path, label = "ເບິ່ງສະລິບ" }: { path: string; label?: string }) {
  const [url, setUrl] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const open = async () => {
    setLoading(true);
    setError(null);
    try {
      const result = await readJson<{ url: string }>(await authenticatedFetch(`/api/profit-split/slips?path=${encodeURIComponent(path)}`));
      setUrl(result.url);
    } catch (err) {
      setError(err instanceof Error ? err.message : "ເປີດສະລິບບໍ່ສຳເລັດ");
    } finally {
      setLoading(false);
    }
  };
  return (
    <>
      <button type="button" onClick={() => void open()} className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-black text-slate-700 hover:bg-slate-100">
        {loading ? <LoaderCircle size={14} className="animate-spin" /> : <ReceiptText size={14} />} {label}
      </button>
      {error && <span role="alert" className="text-xs font-bold text-rose-700">{error}</span>}
      {url && (
        <Modal title="ສະລິບ" labelId="slip-viewer-title" onClose={() => setUrl(null)} wide>
          {/* eslint-disable-next-line @next/next/no-img-element -- signed storage URL */}
          <img src={url} alt="ສະລິບ" className="mx-auto max-h-[70vh] rounded-2xl object-contain" />
          <a href={url} target="_blank" rel="noreferrer" className="mt-3 block text-center text-sm font-black text-slate-700 underline">ເປີດຮູບເຕັມ</a>
        </Modal>
      )}
    </>
  );
}

/** Writes sheets to an .xlsx file; numbers keep thousands separators. */
export async function downloadWorkbook(sheets: Sheet[], fileName: string) {
  const XLSX = await import("xlsx");
  const book = XLSX.utils.book_new();
  for (const sheet of sheets) {
    const worksheet = XLSX.utils.aoa_to_sheet(sheet.rows);
    worksheet["!cols"] = sheet.widths.map((wch) => ({ wch }));
    for (const address of Object.keys(worksheet)) {
      const cell = worksheet[address] as { t?: string; z?: string; v?: unknown } | undefined;
      if (address.startsWith("!") || cell?.t !== "n" || !Number.isInteger(cell.v)) continue;
      cell.z = "#,##0";
    }
    XLSX.utils.book_append_sheet(book, worksheet, sheet.name.slice(0, 31));
  }
  XLSX.writeFile(book, fileName);
}

export function ExportButtons({ onExcel, onPdf, onPrint, busy, disabled = false }: {
  onExcel: () => void; onPdf: () => void; onPrint: () => void; busy: "excel" | "pdf" | null; disabled?: boolean;
}) {
  return (
    <>
      <button type="button" onClick={onExcel} disabled={disabled || Boolean(busy)} className={secondaryButtonClass}>
        {busy === "excel" ? <LoaderCircle size={16} className="animate-spin" /> : <FileSpreadsheet size={16} />} Excel
      </button>
      <button type="button" onClick={onPdf} disabled={disabled || Boolean(busy)} className={secondaryButtonClass}>
        {busy === "pdf" ? <LoaderCircle size={16} className="animate-spin" /> : <FileDown size={16} />} PDF
      </button>
      <button type="button" onClick={onPrint} disabled={disabled || Boolean(busy)} className={secondaryButtonClass} aria-label="ພິມ">
        <Printer size={16} />
      </button>
    </>
  );
}
