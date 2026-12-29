"use client";

import { useState } from "react";
import { FileSpreadsheet, FileText } from "lucide-react";
import toast from "react-hot-toast";
import { addSummary, monthLabel, monthsBack, nextMonth, type SummaryRow } from "@/lib/pay-slips";
import { payrollToday } from "@/lib/payroll-history";
import { formatAmount } from "@/lib/personnel";
import { Card, cardClass, controlClass, errorText, Field, LoadState, PageHeader, secondaryClass, tdClass, thClass, useLoad } from "../_components/ui";

const HEADERS = ["ພະແນກ", "ຄົນ", "ພື້ນຖານ", "ເພີ່ມ", "ຫັກ", "ສຸດທິ"];
const values = (row: Pick<SummaryRow, "count" | "base" | "added" | "deduction" | "net">) => [row.count, row.base, row.added, row.deduction, row.net];

export default function PayrollSummaryPage() {
  const thisMonth = payrollToday().slice(0, 7);
  const [month, setMonth] = useState(thisMonth);
  const [department, setDepartment] = useState("");
  const [exporting, setExporting] = useState(false);
  const { data, error, loading, reload } = useLoad<{ month: string; rows: SummaryRow[] }>(`/api/personnel/summary?month=${month}`);
  // Another month keeps the previous data until its own arrives.
  const ready = data?.month === month ? data : undefined;

  const [year, number] = month.split("-");
  const lastYear = Number(nextMonth(thisMonth).slice(0, 4));
  const departments = [...new Set([...(department ? [department] : []), ...(ready?.rows ?? []).map((row) => row.department)])].sort((a, b) => a.localeCompare(b));
  const rows = (ready?.rows ?? []).filter((row) => !department || row.department === department);
  const months = monthsBack(month, 6).reverse().map((key) => ({ key, ...addSummary(rows.filter((row) => row.month_key === key)) }));
  const current = months[5];
  const highest = Math.max(...months.map((row) => row.net), 1);
  const groups = rows.filter((row) => row.month_key === month && row.count > 0);
  const label = `ເດືອນ ${Number(number)}`;
  const cards = [
    { label: `ຈ່າຍແລ້ວ ${label}`, value: current.net, note: current.draft ? `ຍັງມີຮ່າງ ${formatAmount(current.draft)}` : `${current.count} ຄົນ` },
    { label: "ລວມ 6 ເດືອນຫຼ້າສຸດ", value: addSummary(rows).net, note: `ເດືອນ ${monthLabel(months[0].key)} ຫາ ${monthLabel(month)}` },
    { label: `ເງິນສົດ ${label}`, value: current.cash }, { label: `ເງິນໂອນ ${label}`, value: current.transfer },
    ...(current.unknown ? [{ label: "ບໍ່ລະບຸວິທີ (ລະບົບເກົ່າ)", value: current.unknown }] : []),
  ];

  async function exportFile(kind: "excel" | "pdf") {
    setExporting(true);
    try {
      const name = `payroll-summary-${month}`;
      const table = [...groups.map((row) => [row.department, ...values(row)]), ["ລວມ", ...values(current)]];
      if (kind === "excel") {
        const XLSX = await import("xlsx");
        const book = XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet([HEADERS, ...table]), month);
        XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet([["ເດືອນ", ...HEADERS.slice(1), "ເງິນສົດ", "ເງິນໂອນ", "ບໍ່ລະບຸ"],
          ...months.map((row) => [row.key, ...values(row), row.cash, row.transfer, row.unknown])]), "6 ເດືອນ");
        XLSX.writeFile(book, `${name}.xlsx`);
      } else {
        const { exportReportDocumentAsPdf } = await import("../../reports/_lib");
        await exportReportDocumentAsPdf({
          title: `ສະຫຼຸບເງິນເດືອນ ${monthLabel(month)}`, subtitle: department || "ທຸກພະແນກ",
          summary: cards.map((row) => ({ label: row.label, value: `${formatAmount(row.value)} ກີບ` })), headers: HEADERS,
          rows: table.map((row) => row.map((value) => (typeof value === "number" ? formatAmount(value) : value))),
        }, `${name}.pdf`);
      }
    } catch (err) { toast.error(errorText(err)); } finally { setExporting(false); }
  }

  return (
    <div className="space-y-5 text-[var(--theme-foreground)]">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <PageHeader title="ສະຫຼຸບເງິນເດືອນ" note="ສະເພາະຍອດທີ່ຈ່າຍແລ້ວ ລວມເດືອນທີ່ປິດໃນລະບົບເກົ່າ" />
        <div className="flex gap-2">
          <button type="button" disabled={exporting || !groups.length} onClick={() => void exportFile("excel")} className={secondaryClass}><FileSpreadsheet size={16} />Excel</button>
          <button type="button" disabled={exporting || !groups.length} onClick={() => void exportFile("pdf")} className={secondaryClass}><FileText size={16} />PDF</button>
        </div>
      </div>
      <div className="grid gap-3 sm:grid-cols-3">
        <Field label="ປີ"><select value={year} onChange={(event) => setMonth(`${event.target.value}-${number}`)} className={controlClass}>
          {Array.from({ length: 5 }, (_, index) => String(lastYear - index)).map((value) => <option key={value} value={value}>{value}</option>)}
        </select></Field>
        <Field label="ເດືອນ"><select value={number} onChange={(event) => setMonth(`${year}-${event.target.value}`)} className={controlClass}>
          {Array.from({ length: 12 }, (_, index) => String(index + 1).padStart(2, "0")).map((value) => <option key={value} value={value}>ເດືອນ {Number(value)}</option>)}
        </select></Field>
        <Field label="ພະແນກ"><select value={department} onChange={(event) => setDepartment(event.target.value)} className={controlClass}>
          <option value="">ທຸກພະແນກ</option>{departments.map((name) => <option key={name} value={name}>{name}</option>)}
        </select></Field>
      </div>
      <LoadState loading={loading || (!error && !ready)} error={error} onRetry={reload} />

      {ready && <>
        <section className={`${cardClass} grid gap-5 p-5 sm:grid-cols-2 xl:auto-cols-fr xl:grid-flow-col xl:grid-cols-none`}>
          {cards.map((row, index) => (
            <div key={row.label}>
              <div className="text-sm text-slate-500">{row.label}</div>
              <div className={`font-bold tabular-nums ${index ? "text-xl" : "text-2xl"}`}>{formatAmount(row.value)}{!index && " ກີບ"}</div>
              {row.note && <div className="text-sm text-slate-500">{row.note}</div>}
            </div>
          ))}
        </section>

        <Card title="ຍອດຈ່າຍແຕ່ລະເດືອນ (ກີບ)" right={current.draft > 0 && <span className="text-sm text-slate-500">{label} ຍັງຈ່າຍບໍ່ຄົບ</span>}>
          <ul className="space-y-3 text-sm">
            {months.map((row) => (
              <li key={row.key} className="grid grid-cols-[72px_minmax(0,1fr)_104px] items-center gap-3">
                <span>{monthLabel(row.key)}</span>
                <span aria-hidden className="h-6">{row.net > 0 && <span style={{ width: `${(row.net / highest) * 100}%` }} className={`block h-full min-w-1 rounded ${row.key === month ? "bg-emerald-600" : "bg-emerald-300"}`} />}</span>
                <span className="text-right font-bold tabular-nums">{formatAmount(row.net)}</span>
              </li>
            ))}
          </ul>
        </Card>

        <Card title={`ແຍກຕາມພະແນກ · ${label}`} right={<span className="text-sm text-slate-500">ສະເພາະທີ່ຈ່າຍແລ້ວ</span>}>
          <div className="relative -m-5 overflow-x-auto">
            <table className="w-full min-w-[640px] text-sm">
              <thead className="bg-slate-50 text-slate-500"><tr>{HEADERS.map((text, index) => <th key={text} className={`${thClass} ${index ? "!text-right" : ""}`}>{text}</th>)}</tr></thead>
              <tbody>
                {groups.map((row) => <tr key={row.department} className="border-t border-[var(--theme-border)]"><td className={tdClass}>{row.department}</td><Amounts row={row} /></tr>)}
                {groups.length > 0 ? <tr className="border-t border-[var(--theme-border)] bg-emerald-50 font-bold"><td className={tdClass}>ລວມ</td><Amounts row={current} /></tr>
                  : <tr><td colSpan={6} className="px-4 py-12 text-center text-slate-500">ເດືອນນີ້ຍັງບໍ່ມີການຈ່າຍ</td></tr>}
              </tbody>
            </table>
          </div>
        </Card>
      </>}
    </div>
  );
}

const Amounts = ({ row }: { row: Parameters<typeof values>[0] }) => values(row).map((value, index) => (
  <td key={index} className={`${tdClass} text-right tabular-nums ${index === 4 ? "font-bold" : ""}`}>{formatAmount(value)}</td>
));
