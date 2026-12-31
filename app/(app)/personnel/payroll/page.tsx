"use client";

import Link from "next/link";
import { useState } from "react";
import { FileDown, FileImage, FileSpreadsheet, FileText } from "lucide-react";
import toast from "react-hot-toast";
import { dayLabel, monthLabel, monthsBack, nextMonth, NO_DEPARTMENT, openLines, paidLines, totals, type PayLine, type PayrollData, type PaySlip } from "@/lib/pay-slips";
import { payrollToday } from "@/lib/payroll-history";
import { formatAmount, PAY_METHOD_LABELS } from "@/lib/personnel";
import { Card, cardClass, controlClass, errorText, Field, LoadState, PageHeader, primaryClass, secondaryClass, sendJson, Tag, tdClass, thClass, useLoad } from "../_components/ui";
import { PayslipDialog } from "./_payslip";
import { downloadPayslips, type PayslipFormat, type PayslipRow as Row } from "./_payslip-download";

type CancelTarget = { slip: PaySlip; line?: PayLine };
const STATUS = { draft: ["amber", "ຮ່າງ"], paid: ["sky", "ຈ່າຍແລ້ວ"], cancelled: ["gray", "ຍົກເລີກແລ້ວ"] } as const;
const FORMATS = [{ format: "jpg", label: "JPG", Icon: FileImage }, { format: "pdf", label: "PDF", Icon: FileDown }] as const;
const linkClass = "whitespace-nowrap font-bold text-emerald-700 hover:underline";
const dangerClass = "whitespace-nowrap font-bold text-rose-700 hover:underline";
const methodLabel = (line: PayLine) => (line.pay_method ? PAY_METHOD_LABELS[line.pay_method] : "ບໍ່ລະບຸ");

export default function PayrollStatementPage() {
  const thisMonth = payrollToday().slice(0, 7);
  const [month, setMonth] = useState(thisMonth);
  const [department, setDepartment] = useState("");
  const [search, setSearch] = useState("");
  const [viewing, setViewing] = useState<Row | null>(null);
  const [cancelling, setCancelling] = useState<CancelTarget | null>(null);
  const [exporting, setExporting] = useState(false);
  const [saving, setSaving] = useState<{ format: PayslipFormat; lineId?: string; done: number; total: number } | null>(null);
  const { data, error, loading, reload } = useLoad<PayrollData>(`/api/personnel/payroll?year=${month.slice(0, 4)}`);
  // Another year keeps the previous data until its own arrives.
  const ready = data && data.year === month.slice(0, 4) ? data : undefined;

  const slips = (ready?.slips ?? []).filter((slip) => slip.month_key === month);
  const query = search.trim().toLowerCase();
  const matches = ({ line }: Row) => (!department || (line.department_name || NO_DEPARTMENT) === department)
    && `${line.employee_code} ${line.full_name}`.toLowerCase().includes(query);
  const rows = (pick: (slip: PaySlip) => PayLine[]) => slips.flatMap((slip) => pick(slip).map((line) => ({ slip, line }))).filter(matches);
  const paid = rows(paidLines);
  const drafts = rows((slip) => (slip.status === "draft" ? slip.lines : []));
  const cancelled = rows((slip) => slip.lines.filter((line) => line.cancelled_at));
  const groups = [...new Set(paid.map(({ line }) => line.department_name || NO_DEPARTMENT))]
    .map((name) => ({ name, rows: paid.filter(({ line }) => (line.department_name || NO_DEPARTMENT) === name) }));
  const departments = [...new Set([...(ready?.departments ?? []).map((row) => row.name), ...slips.flatMap((slip) => slip.lines.map((line) => line.department_name || NO_DEPARTMENT))])];

  const card = (label: string, list: Row[], note?: string) => ({ label, value: totals(list.map((row) => row.line)).net, note: note ?? `${list.length} ຄົນ` });
  const slipCount = (list: Row[]) => `${list.length} ຄົນ · ${new Set(list.map((row) => row.slip.id)).size} ໃບ`;
  const unknown = paid.filter(({ line }) => !line.pay_method);
  const cards = [
    card(`ຈ່າຍແລ້ວ ເດືອນ ${monthLabel(month)}`, paid, slipCount(paid)), card("ຍັງເປັນຮ່າງ", drafts, slipCount(drafts)),
    card("ເງິນສົດ", paid.filter(({ line }) => line.pay_method === "cash")), card("ເງິນໂອນ", paid.filter(({ line }) => line.pay_method === "transfer")),
    ...(unknown.length ? [card("ບໍ່ລະບຸວິທີ (ລະບົບເກົ່າ)", unknown)] : []),
  ];

  const HEADERS = ["ເລກທີ", "ວັນຈ່າຍ", "ລະຫັດ", "ພະນັກງານ", "ພະແນກ", "ຕຳແໜ່ງ", "ເງິນເດືອນພື້ນຖານ", "ເພີ່ມ", "ຫັກ", "ຮັບສຸດທິ", "ວິທີຈ່າຍ"];
  const exportRows = () => paid.map(({ slip, line }) => [
    slip.old ? "ລະບົບເກົ່າ" : slip.pr_no, dayLabel(line.pay_date ?? slip.pay_date), line.employee_code, line.full_name, line.department_name || "-", line.job_title || "-",
    line.base_salary, totals([line]).added, line.deduction, line.net, methodLabel(line),
  ]);

  async function exportFile(kind: "excel" | "pdf") {
    setExporting(true);
    try {
      const name = `payroll-${month}`;
      if (kind === "excel") {
        const XLSX = await import("xlsx");
        const sum = totals(paid.map((row) => row.line));
        const book = XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet([HEADERS, ...exportRows(), ["ລວມ", "", "", `${sum.count} ຄົນ`, "", "", sum.base, sum.added, sum.deduction, sum.net, ""]]), month);
        XLSX.writeFile(book, `${name}.xlsx`);
      } else {
        const { exportReportDocumentAsPdf } = await import("../../reports/_lib");
        await exportReportDocumentAsPdf({
          title: `Statement ເງິນເດືອນ ${monthLabel(month)}`, subtitle: department || "ທຸກພະແນກ",
          summary: cards.filter((row) => row.label !== "ຍັງເປັນຮ່າງ").map((row) => ({ label: row.label, value: `${formatAmount(row.value)} ກີບ` })),
          headers: HEADERS, rows: exportRows().map((row) => row.map((value) => (typeof value === "number" ? formatAmount(value) : value))),
        }, `${name}.pdf`);
      }
    } catch (err) { toast.error(errorText(err)); } finally { setExporting(false); }
  }

  // One employee with lineId, otherwise every paid payslip the filters show.
  async function savePayslips(list: Row[], format: PayslipFormat, lineId?: string) {
    if (saving || !ready || !list.length) return;
    setSaving({ format, lineId, done: 0, total: list.length });
    try {
      await downloadPayslips(list, ready.slips, format, `payslips-${month}-${format}.zip`, (done) => setSaving({ format, lineId, done, total: list.length }));
      toast.success(`ດາວໂຫຼດໃບຈ່າຍ ${format.toUpperCase()} ${list.length} ໃບແລ້ວ`);
    } catch (err) { toast.error(errorText(err)); } finally { setSaving(null); }
  }

  return (
    <div className="space-y-5 text-[var(--theme-foreground)]">
      <PageHeader title="ເງິນເດືອນ" note="Statement ການຈ່າຍແຕ່ລະພະແນກ ແລະ ພະນັກງານ" addHref="/personnel/payroll/new" addLabel="ສ້າງໃບຈ່າຍ" />
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        <Field label="ເດືອນ">
          <select value={month} onChange={(event) => setMonth(event.target.value)} className={controlClass}>
            {monthsBack(nextMonth(thisMonth), 37).map((key) => <option key={key} value={key}>ເດືອນ {monthLabel(key)}</option>)}
          </select>
        </Field>
        <Field label="ພະແນກ">
          <select value={department} onChange={(event) => setDepartment(event.target.value)} className={controlClass}>
            <option value="">ທຸກພະແນກ</option>{departments.map((name) => <option key={name} value={name}>{name}</option>)}
          </select>
        </Field>
        <Field label="ພະນັກງານ"><input type="search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="ຄົ້ນຫາຊື່ / ລະຫັດ" className={controlClass} /></Field>
      </div>
      <LoadState loading={loading || (!error && !ready)} error={error} onRetry={reload} />

      {ready && <>
        <section className={`${cardClass} grid gap-5 p-5 sm:grid-cols-2 xl:auto-cols-fr xl:grid-flow-col xl:grid-cols-none`}>
          {cards.map((row, index) => (
            <div key={row.label}>
              <div className="text-sm text-slate-500">{row.label}</div>
              <div className={`font-bold tabular-nums ${index ? "text-xl" : "text-2xl"}`}>{formatAmount(row.value)}{!index && " ກີບ"}</div>
              <div className="text-sm text-slate-500">{row.note}</div>
            </div>
          ))}
        </section>
        <div className="flex flex-wrap justify-end gap-2">
          <button type="button" disabled={exporting || !paid.length} onClick={() => void exportFile("excel")} className={secondaryClass}><FileSpreadsheet size={16} />Excel</button>
          <button type="button" disabled={exporting || !paid.length} onClick={() => void exportFile("pdf")} className={secondaryClass}><FileText size={16} />PDF</button>
          {FORMATS.map(({ format, label, Icon }) => (
            <button key={format} type="button" disabled={Boolean(saving) || !paid.length} onClick={() => void savePayslips(paid, format)} title="ແຍກໄຟລ໌ລະຄົນ. ຖ້າມີຫຼາຍໃບ ຈະລວມຢູ່ໃນ ZIP ດຽວ" className={primaryClass}>
              <Icon size={16} />{saving?.format === format && !saving.lineId ? `ກຳລັງສ້າງ ${saving.done}/${saving.total}` : `ໃບຈ່າຍ ${label} ທັງໝົດ (${paid.length})`}
            </button>
          ))}
        </div>

        <TableCard title="ໃບຈ່າຍເງິນເດືອນ" note="ເດືອນໜຶ່ງສ້າງໄດ້ຫຼາຍໃບ" head={["ເລກທີ", "ຫົວຂໍ້", "ວັນຈ່າຍ", ">ຄົນ", ">ຍອດສຸດທິ", "ສະຖານະ", ""]}>
          {slips.map((slip) => {
            const lines = openLines(slip);
            const [tone, label] = STATUS[slip.status];
            return (
              <tr key={slip.id} className="border-t border-[var(--theme-border)]">
                <td className={`${tdClass} font-bold`}>{slip.old ? <Tag tone="gray">ລະບົບເກົ່າ</Tag> : <Link href={`/personnel/payroll/${slip.id}`} className="hover:underline">{slip.pr_no}</Link>}</td>
                <td className={tdClass}>{slip.title}{slip.tags.length > 0 && <div className="text-xs text-slate-500">{slip.tags.map((tag) => `#${tag}`).join(" ")}</div>}</td>
                <td className={`${tdClass} whitespace-nowrap`}>{dayLabel(slip.pay_date)}</td>
                <td className={`${tdClass} text-right tabular-nums`}>{lines.length}</td>
                <td className={`${tdClass} text-right tabular-nums`}>{formatAmount(totals(lines).net)}</td>
                <td className={tdClass}><Tag tone={tone}>{label}</Tag>{slip.status === "cancelled" && <div className="mt-1 text-xs text-slate-500">{slip.cancel_reason} · {slip.cancelled_by_name}</div>}</td>
                <td className={`${tdClass} space-x-4 text-right`}>
                  {slip.status === "draft" && <Link href={`/personnel/payroll/${slip.id}`} aria-label={`ແກ້ໄຂ ${slip.pr_no}`} className={linkClass}>ແກ້ໄຂ</Link>}
                  {!slip.old && slip.status !== "cancelled" && <button type="button" aria-label={`ຍົກເລີກ ${slip.pr_no}`} onClick={() => setCancelling({ slip })} className={dangerClass}>{slip.status === "draft" ? "ຍົກເລີກຮ່າງ" : "ຍົກເລີກທັງໃບ"}</button>}
                </td>
              </tr>
            );
          })}
          {!slips.length && <EmptyRow span={7}>ເດືອນນີ້ຍັງບໍ່ມີໃບຈ່າຍ</EmptyRow>}
        </TableCard>

        {groups.map((group) => {
          const sum = totals(group.rows.map((row) => row.line));
          return (
            <TableCard key={group.name} title={`Statement · ${group.name}`} note="ສະເພາະລາຍການທີ່ຈ່າຍແລ້ວ" head={["ພະນັກງານ", ">ເງິນເດືອນພື້ນຖານ", ">ເພີ່ມ", ">ຫັກ", ">ຮັບສຸດທິ", "ວິທີຈ່າຍ", ""]}>
              {group.rows.map((row) => {
                const { slip, line } = row;
                return (
                  <tr key={line.id} className="border-t border-[var(--theme-border)]">
                    <td className={tdClass}><div className="font-bold">{line.full_name}</div><div className="text-xs text-slate-500">{[line.employee_code, line.job_title].filter(Boolean).join(" · ")}</div></td>
                    {[line.base_salary, totals([line]).added, line.deduction].map((value, index) => <td key={index} className={`${tdClass} text-right tabular-nums`}>{formatAmount(value)}</td>)}
                    <td className={`${tdClass} text-right font-bold tabular-nums`}>{formatAmount(line.net)}</td>
                    <td className={tdClass}><div className="font-semibold">{methodLabel(line)}</div><div className="whitespace-nowrap text-xs text-slate-500">{slip.old ? "ລະບົບເກົ່າ" : slip.pr_no} · {dayLabel(line.pay_date ?? slip.pay_date)}</div></td>
                    <td className={`${tdClass} text-right`}><div className="flex flex-col items-end gap-1.5">
                      <button type="button" aria-label={`ເບິ່ງໃບຈ່າຍ ${line.full_name}`} onClick={() => setViewing(row)} className={linkClass}>ເບິ່ງໃບຈ່າຍ</button>
                      <div className="flex gap-3">
                        {FORMATS.map(({ format, label, Icon }) => (
                          <button key={format} type="button" disabled={Boolean(saving)} aria-label={`ດາວໂຫຼດ ${label} ${line.full_name}`} onClick={() => void savePayslips([row], format, line.id)} className={`${linkClass} inline-flex items-center gap-1 disabled:opacity-50`}>
                            <Icon size={14} />{saving?.format === format && saving.lineId === line.id ? "…" : label}
                          </button>
                        ))}
                      </div>
                      {!slip.old && <button type="button" aria-label={`ຍົກເລີກ ${line.full_name}`} onClick={() => setCancelling(row)} className={dangerClass}>ຍົກເລີກລາຍຄົນ</button>}
                    </div></td>
                  </tr>
                );
              })}
              <tr className="border-t border-[var(--theme-border)] bg-emerald-50 font-bold">
                <td className={tdClass}>ລວມ {sum.count} ຄົນ</td>
                {[sum.base, sum.added, sum.deduction, sum.net].map((value, index) => <td key={index} className={`${tdClass} text-right tabular-nums`}>{formatAmount(value)}</td>)}
                <td colSpan={2} />
              </tr>
            </TableCard>
          );
        })}

        {cancelled.length > 0 && (
          <TableCard title="ລາຍການທີ່ຍົກເລີກ" note="ເກັບໄວ້ເປັນປະຫວັດ ບໍ່ລວມໃນຍອດ" head={["ພະນັກງານ", "ໃບຈ່າຍ", ">ຍອດທີ່ຍົກເລີກ", "ເຫດຜົນ", "ຍົກເລີກໂດຍ"]}>
            {cancelled.map(({ slip, line }) => (
              <tr key={line.id} className="border-t border-[var(--theme-border)] text-slate-500">
                <td className={tdClass}>{line.full_name} <span className="text-xs">{line.employee_code}</span></td>
                <td className={tdClass}>{slip.old ? "ລະບົບເກົ່າ" : slip.pr_no}</td>
                <td className={`${tdClass} text-right tabular-nums line-through`}>{formatAmount(line.net)}</td>
                <td className={tdClass}>{line.cancel_reason || "-"}</td>
                <td className={tdClass}>{line.cancelled_by_name || "-"} · {dayLabel(payrollToday(new Date(line.cancelled_at!)))}</td>
              </tr>
            ))}
          </TableCard>
        )}
      </>}

      {viewing && ready && <PayslipDialog slip={viewing.slip} line={viewing.line} slips={ready.slips} onClose={() => setViewing(null)} />}
      {cancelling && <CancelDialog target={cancelling} onClose={() => setCancelling(null)} onDone={() => { setCancelling(null); reload(); }} />}
    </div>
  );
}

const EmptyRow = ({ span, children }: { span: number; children: string }) => <tr><td colSpan={span} className="px-4 py-12 text-center text-slate-500">{children}</td></tr>;

/** A heading starting with ">" is right-aligned. */
function TableCard({ title, note, head, children }: { title: string; note: string; head: string[]; children: React.ReactNode }) {
  return (
    <Card title={title} right={<span className="text-sm text-slate-500">{note}</span>}>
      <div className="-m-5 relative overflow-x-auto">
        <table className="w-full min-w-[860px] text-sm">
          <thead className="bg-slate-50 text-slate-500"><tr>{head.map((label, index) => <th key={index} className={`${thClass} ${label.startsWith(">") ? "!text-right" : ""}`}>{label.replace(">", "") || <span className="sr-only">ຈັດການ</span>}</th>)}</tr></thead>
          <tbody>{children}</tbody>
        </table>
      </div>
    </Card>
  );
}

function CancelDialog({ target: { slip, line }, onClose, onDone }: { target: CancelTarget; onClose: () => void; onDone: () => void }) {
  const [reason, setReason] = useState("");
  const [saving, setSaving] = useState(false);
  const lines = line ? [line] : openLines(slip);
  const title = line ? `ຍົກເລີກການຈ່າຍ ${line.full_name}` : `ຍົກເລີກ ${slip.pr_no} ${slip.status === "draft" ? "(ຮ່າງ)" : "ທັງໃບ"}`;

  async function submit() {
    if (saving || !reason.trim()) return;
    setSaving(true);
    try {
      await sendJson("/api/personnel/payroll", "PATCH", { slipId: slip.id, lineId: line?.id ?? null, reason });
      toast.success("ຍົກເລີກແລ້ວ");
      onDone();
    } catch (err) { toast.error(errorText(err)); setSaving(false); }
  }

  return (
    <div role="dialog" aria-modal="true" aria-label={title} onKeyDown={(event) => { if (event.key === "Escape" && !saving) onClose(); }} className="fixed inset-0 z-[90] grid place-items-center overflow-auto bg-slate-900/60 p-4">
      <form onSubmit={(event) => { event.preventDefault(); void submit(); }} className={`${cardClass} w-full max-w-md space-y-4 p-5`}>
        <h2 className="text-lg font-bold">{title}</h2>
        <p className="text-sm">{lines.length} ຄົນ · <strong className="tabular-nums">{formatAmount(totals(lines).net)} ກີບ</strong></p>
        {slip.status === "paid" && <p className="text-sm text-slate-500">ຍອດຈະອອກຈາກ Statement ແລະ ລາຍຈ່າຍ. ປະຫວັດຍັງເກັບໄວ້ ແລະ ສ້າງໃບຈ່າຍໃໝ່ໃຫ້ຄົນນີ້ໄດ້.</p>}
        <Field label="ເຫດຜົນ" required><textarea autoFocus rows={3} maxLength={500} value={reason} onChange={(event) => setReason(event.target.value)} className={controlClass} /></Field>
        <div className="flex justify-end gap-2">
          <button type="button" disabled={saving} onClick={onClose} className={secondaryClass}>ກັບຄືນ</button>
          <button type="submit" disabled={saving || !reason.trim()} className="inline-flex min-h-11 items-center rounded-xl bg-rose-600 px-4 text-sm font-bold text-white hover:bg-rose-700 disabled:opacity-50">{saving ? "ກຳລັງຍົກເລີກ…" : "ຢືນຢັນຍົກເລີກ"}</button>
        </div>
      </form>
    </div>
  );
}
