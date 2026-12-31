"use client";

import Image from "next/image";
import type { ReactNode } from "react";
import { createPortal } from "react-dom";
import { Printer, X } from "lucide-react";
import bgSportLogo from "@/app/BGSPORTLOGO.png";
import { dayLabel, slipRows, yearToDate, type PayLine, type PaySlip } from "@/lib/pay-slips";
import { formatAmount, PAY_METHOD_LABELS } from "@/lib/personnel";
import { primaryClass, secondaryClass } from "../_components/ui";

const LINE = "#c4c8c4", DARK = "#6b716c", FILL = "#f0f1f0";
const ROWS_HEIGHT = 146;
export const PAYSLIP_WIDTH = 794, PAYSLIP_HEIGHT = 559;
type Slip = Pick<PaySlip, "pr_no" | "status" | "month_key" | "pay_date" | "period_start" | "period_end">;

const Info = ({ label, width, children }: { label: string; width: number; children: ReactNode }) => (
  <div style={{ display: "flex", gap: 8 }}><span style={{ flex: "none", width, color: "#535953" }}>{label}</span><span style={{ minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>: {children}</span></div>
);

/** A5 landscape, 210 x 148 mm at 96 dpi. Every figure comes from the pay form. */
export function Payslip({ slip, line, year, logoSrc }: { slip: Slip; line: PayLine; year: ReturnType<typeof yearToDate>; logoSrc?: string }) {
  const { income, deductions } = slipRows(line);
  const count = Math.max(income.length, deductions.length);
  // Rows tighten when there are many items, so the slip always stays one page.
  const rowHeight = Math.min(25, ROWS_HEIGHT / count);
  const cell = (index: number) => ({ borderRight: index < 3 ? `1px solid ${LINE}` : undefined, textAlign: index % 2 ? "right" as const : "left" as const });
  const itemCell = { height: rowHeight, padding: "0 14px", fontSize: Math.min(13, rowHeight / 1.45), whiteSpace: "nowrap" as const, overflow: "hidden", textOverflow: "ellipsis" };
  const table = { width: "100%", borderCollapse: "separate" as const, borderSpacing: 0, tableLayout: "fixed" as const };
  const yearCells = [
    // The owner wants 0 here for now; year.gross holds the real figure.
    ["ລາຍຮັບສະສົມ (ກີບ)", formatAmount(0)], ["ອາກອນສະສົມ (ກີບ)", formatAmount(year.tax)],
    ["ປະກັນສັງຄົມສະສົມ (ກີບ)", formatAmount(year.social_security)], ["ຍອດຫັກສະສົມ (ກີບ)", formatAmount(year.other)], ["ລາຍເຊັນຜູ້ຮັບເງິນ", ""],
  ];
  return (
    <article data-payslip style={{ position: "relative", width: PAYSLIP_WIDTH, height: PAYSLIP_HEIGHT, boxSizing: "border-box", overflow: "hidden", padding: "20px 28px", background: "#fff", color: "#1c211d", fontSize: 13, lineHeight: 1.45 }}>
      <div style={{ display: "flex", gap: 16, borderBottom: `1px solid ${LINE}`, paddingBottom: 10 }}>
        <Image src={logoSrc ?? bgSportLogo} width={bgSportLogo.width} height={bgSportLogo.height} alt="BG Sport" loading="eager" unoptimized style={{ flex: "none", width: 84, height: "auto", alignSelf: "flex-start", marginTop: 4 }} />
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontSize: 15, fontWeight: 700 }}>BG SPORT (ບີຈີ ສະປອດ)</div>
          <div style={{ fontWeight: 600 }}>ຂໍ້ມູນພະນັກງານ</div>
          <Info label="ຊື່-ນາມສະກຸນ (ລະຫັດ)" width={138}>{line.full_name} ({line.employee_code})</Info>
          <Info label="ພະແນກ" width={138}>{line.department_name || "-"}</Info>
          <Info label="ຕຳແໜ່ງ" width={138}>{line.job_title || "-"}</Info>
          <Info label="ຮັບເງິນໂດຍ" width={138}>{line.pay_method ? [PAY_METHOD_LABELS[line.pay_method], line.pay_method === "transfer" && line.bank_name].filter(Boolean).join(" · ") : "-"}</Info>
        </div>
        <div style={{ flex: "none", width: 216 }}>
          <div style={{ fontSize: 15, fontWeight: 700 }}>ໃບຈ່າຍເງິນເດືອນ/PaySlip</div>
          <div style={{ fontWeight: 600 }}>ຮອບເງິນເດືອນ</div>
          <Info label="ຕັ້ງແຕ່ວັນທີ" width={96}>{dayLabel(slip.period_start)}</Info>
          <Info label="ຫາວັນທີ" width={96}>{dayLabel(slip.period_end)}</Info>
          <Info label="ວັນທີຊຳລະ" width={96}>{dayLabel(line.pay_date ?? slip.pay_date)}</Info>
          <Info label="ເລກທີ" width={96}>{slip.pr_no}{slip.status === "draft" && " (ຮ່າງ)"}</Info>
        </div>
      </div>
      <div style={{ padding: "8px 0 6px", fontSize: 14, fontWeight: 600 }}>ລາຍການເງິນເດືອນ : {slip.month_key.replace("-", "/")}</div>
      <table style={{ ...table, border: `1px solid ${LINE}` }}>
        <thead><tr>{[["ລາຍຮັບ", 32], ["ຈຳນວນເງິນ (ກີບ)", 18], ["ລາຍການຫັກ", 32], ["ຈຳນວນເງິນ (ກີບ)", 18]].map(([label, width], index) => (
          <th key={index} scope="col" style={{ ...cell(index), width: `${width}%`, borderBottom: `1px solid ${LINE}`, padding: "6px 14px", fontWeight: 600 }}>{label}</th>
        ))}</tr></thead>
        <tbody>
          {Array.from({ length: count }, (_, row) => (
            <tr key={row}>{[income[row]?.label, income[row] && formatAmount(income[row].amount), deductions[row]?.label, deductions[row] && formatAmount(deductions[row].amount)]
              .map((value, index) => <td key={index} style={{ ...cell(index), ...itemCell }}>{value}</td>)}</tr>
          ))}
          <tr>{[0, 1, 2, 3].map((index) => <td key={index} style={{ ...cell(index), height: ROWS_HEIGHT - count * rowHeight, padding: 0 }} />)}</tr>
        </tbody>
        <tfoot><tr>{["ລາຍຮັບລວມ", formatAmount(line.gross), "ລາຍການຫັກລວມ", formatAmount(line.deduction)].map((value, index) => (
          <td key={index} style={{ ...cell(index), padding: "6px 14px", background: FILL, fontWeight: 600 }}>{value}</td>
        ))}</tr></tfoot>
      </table>
      <div style={{ marginLeft: "50%", boxSizing: "border-box", display: "flex", justifyContent: "space-between", padding: "7px 14px", background: FILL, border: `1px solid ${LINE}`, borderTop: 0, borderBottom: `1.5px solid ${DARK}`, fontSize: 15, fontWeight: 700 }}>
        <span>ເງິນຮັບສຸດທິ</span><span>{formatAmount(line.net)} ກີບ</span>
      </div>
      <div style={{ padding: "8px 0 6px", fontSize: 14, fontWeight: 600 }}>ລວມລາຍຮັບທັງປີ : {slip.month_key.slice(0, 4)}</div>
      <table style={{ ...table, border: `1px solid ${DARK}`, textAlign: "center" }}>
        <thead><tr>{yearCells.map(([label], index) => <th key={label} scope="col" style={{ width: "20%", borderRight: index < 4 ? `1px solid ${DARK}` : undefined, borderBottom: `1px solid ${DARK}`, padding: "6px 2px", fontWeight: 600, fontSize: 12 }}>{label}</th>)}</tr></thead>
        <tbody><tr>{yearCells.map(([label, value], index) => <td key={label} style={{ borderRight: index < 4 ? `1px solid ${DARK}` : undefined, height: 40, padding: "0 4px" }}>{value}</td>)}</tr></tbody>
      </table>
    </article>
  );
}

// While open, printing the page prints only the slip.
const PRINT_CSS = `
@page { size: A5 landscape; margin: 0; }
@media print {
  html, body { margin: 0 !important; padding: 0 !important; background: #fff !important; min-height: 0 !important; height: auto !important; }
  body > *:not(.payslip-print) { display: none !important; }
  .payslip-print { position: static !important; display: block !important; padding: 0 !important; background: #fff !important; overflow: visible !important; }
  .payslip-print .payslip-tools { display: none !important; }
  .payslip-print article { -webkit-print-color-adjust: exact; print-color-adjust: exact; break-inside: avoid; }
}`;

export function PayslipDialog({ slip, line, slips, onClose }: { slip: Slip; line: PayLine; slips: readonly PaySlip[]; onClose: () => void }) {
  return createPortal(
    <div role="dialog" aria-modal="true" aria-label={`ໃບຈ່າຍເງິນເດືອນ ${line.full_name}`} onKeyDown={(event) => { if (event.key === "Escape") onClose(); }}
      className="payslip-print fixed inset-0 z-[100] overflow-auto bg-slate-900/60 p-4">
      <style>{PRINT_CSS}</style>
      <div className="payslip-tools sticky left-0 mx-auto mb-3 flex max-w-[794px] flex-wrap justify-end gap-2">
        <button type="button" autoFocus onClick={() => window.print()} className={primaryClass}><Printer size={16} />ພິມ A5</button>
        <button type="button" onClick={onClose} className={secondaryClass}><X size={16} />ປິດ</button>
      </div>
      <div className="mx-auto w-[794px]"><Payslip slip={slip} line={line} year={yearToDate(slips, line, slip.month_key)} /></div>
    </div>, document.body);
}
