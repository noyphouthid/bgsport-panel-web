"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import toast from "react-hot-toast";
import Swal from "sweetalert2";
import { LoaderCircle } from "lucide-react";
import { authenticatedFetch } from "@/lib/authenticated-fetch";
import { useDashboardPrivacy } from "@/lib/use-dashboard-privacy";
import { MOVEMENT_LABELS, type FundBalance, type MovementInput, type ProfitSplitMovement } from "@/lib/profit-split";
import { exportReportDocumentAsPdf, openReportPrintWindow } from "../../../reports/_lib";
import { buildFundExport, buildFundLedgerRows, type FundLedgerLine, type FundLedgerRow } from "@/lib/profit-split-export";
import { profitSplitDateLabel } from "../../_components/dates";
import {
  ExportButtons,
  FUND_STYLES,
  FundDot,
  PageHeader,
  SlipButton,
  SlipInput,
  cardClass,
  formatLak,
  formatNumber,
  inputClass,
  primaryButtonClass,
  downloadWorkbook,
  readJson,
  todayInVientiane,
  useProfitSplitData,
} from "../../_components/shared";

type Ledger = { balance: FundBalance | null; lines: FundLedgerLine[]; movements: ProfitSplitMovement[] };
type Filter = "all" | "in" | "out";

const HIDDEN = "••••••";
const KIND_CHIP: Record<FundLedgerRow["kind"], string> = {
  allocation: "bg-indigo-50 text-indigo-800",
  deposit: "bg-green-100 text-green-800",
  move_in: "bg-sky-50 text-sky-800",
  withdraw: "bg-rose-50 text-rose-800",
  move_out: "bg-amber-50 text-amber-800",
};
const FORM_KINDS: { value: MovementInput; label: string }[] = [
  { value: "withdraw", label: "ຖອນໃຊ້" },
  { value: "deposit", label: "ເຕີມເງິນເຂົ້າ" },
  { value: "move", label: "ຍ້າຍໄປກອງອື່ນ" },
];

export default function ProfitSplitFundPage() {
  const params = useParams<{ id: string }>();
  const fundId = params.id;
  const { data, loading, error, reload } = useProfitSplitData();
  const { hideTotals, toggleTotals } = useDashboardPrivacy();
  const [ledger, setLedger] = useState<Ledger | null>(null);
  const [ledgerError, setLedgerError] = useState<string | null>(null);
  const [filter, setFilter] = useState<Filter>("all");
  const [kind, setKind] = useState<MovementInput>("withdraw");
  const [targetId, setTargetId] = useState("");
  const [amount, setAmount] = useState("");
  const [occurredOn, setOccurredOn] = useState(todayInVientiane);
  const [title, setTitle] = useState("");
  const [note, setNote] = useState("");
  const [slip, setSlip] = useState<File | null>(null);
  const [saving, setSaving] = useState(false);
  const [exporting, setExporting] = useState<"excel" | "pdf" | null>(null);
  const money = (value: number) => (hideTotals ? HIDDEN : formatLak(value));
  const plain = (value: number) => (hideTotals ? HIDDEN : formatNumber(value));

  const loadLedger = useCallback(async () => {
    setLedgerError(null);
    try {
      setLedger(await readJson<Ledger>(await authenticatedFetch(`/api/profit-split/movements?fund=${encodeURIComponent(fundId)}`)));
    } catch (err) {
      setLedgerError(err instanceof Error ? err.message : "ໂຫຼດບັນຊີບໍ່ສຳເລັດ");
    }
  }, [fundId]);

  useEffect(() => {
    const timer = setTimeout(() => void loadLedger(), 0);
    return () => clearTimeout(timer);
  }, [loadLedger]);

  const fund = data?.funds.find((item) => item.id === fundId) ?? null;
  const otherFunds = (data?.funds ?? []).filter((item) => item.id !== fundId);
  const balance = ledger?.balance?.balance_lak ?? 0;

  const rows = useMemo(() => {
    if (!ledger) return [];
    const nameOf = (id: string | null) => data?.funds.find((item) => item.id === id)?.name ?? "-";
    return buildFundLedgerRows(ledger.lines, ledger.movements, nameOf).reverse();
  }, [ledger, data]);

  const visibleRows = rows.filter((row) => filter === "all" || (filter === "in" ? row.amount > 0 : row.amount < 0));
  const amountValue = Number(amount.replace(/,/g, ""));
  const amountValid = Number.isSafeInteger(amountValue) && amountValue > 0;
  const overdraw = kind !== "deposit" && amountValid && amountValue > balance;
  const canSave = amountValid && !overdraw && title.trim() && occurredOn && (kind !== "move" || targetId) && !saving;

  const save = async () => {
    if (!canSave) return;
    setSaving(true);
    try {
      const form = new FormData();
      form.set("kind", kind);
      form.set("fundId", fundId);
      if (kind === "move") form.set("targetFundId", targetId);
      form.set("amountLak", String(amountValue));
      form.set("occurredOn", occurredOn);
      form.set("title", title);
      form.set("note", note);
      if (slip) form.set("slip", slip);
      await readJson(await authenticatedFetch("/api/profit-split/movements", { method: "POST", body: form }));
      toast.success("ບັນທຶກແລ້ວ");
      setAmount("");
      setTitle("");
      setNote("");
      setSlip(null);
      await Promise.all([loadLedger(), reload()]);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "ບັນທຶກບໍ່ສຳເລັດ");
    } finally {
      setSaving(false);
    }
  };

  // Exports list the ledger oldest first, as a statement reads.
  const fundExport = () => {
    const current = data?.funds.find((item) => item.id === fundId);
    return current && ledger ? buildFundExport({ fund: current, balance: ledger.balance, rows: [...rows].reverse() }) : null;
  };
  const exportExcel = async () => {
    const report = fundExport();
    if (!report) return;
    setExporting("excel");
    try {
      await downloadWorkbook(report.sheets, `${report.fileBase}.xlsx`);
    } catch {
      toast.error("Export ບໍ່ສຳເລັດ");
    } finally {
      setExporting(null);
    }
  };
  const exportPdf = async () => {
    const report = fundExport();
    if (!report) return;
    setExporting("pdf");
    try {
      await exportReportDocumentAsPdf(report.printable, `${report.fileBase}.pdf`);
    } catch {
      toast.error("ສ້າງ PDF ບໍ່ສຳເລັດ");
    } finally {
      setExporting(null);
    }
  };
  const print = () => {
    const report = fundExport();
    if (report && !openReportPrintWindow(report.printable)) toast.error("ກະລຸນາອະນຸຍາດໃຫ້ເປີດໜ້າຕ່າງໃໝ່ (popup) ເພື່ອພິມ");
  };

  const cancel = async (movement: ProfitSplitMovement) => {
    const result = await Swal.fire({
      icon: "warning",
      title: "ຍົກເລີກລາຍການນີ້?",
      text: movement.kind.startsWith("move") ? "ຈະຍົກເລີກທັງສອງຝັ່ງຂອງການຍ້າຍ" : "ລາຍການຈະຍັງເຫັນຢູ່ ແຕ່ບໍ່ນັບໃນຍອດ",
      input: "text",
      inputPlaceholder: "ເຫດຜົນ (ບໍ່ບັງຄັບ)",
      inputAttributes: { maxlength: "500" },
      showCancelButton: true,
      confirmButtonText: "ຍົກເລີກລາຍການ",
      cancelButtonText: "ບໍ່",
      confirmButtonColor: "#be123c",
    });
    if (!result.isConfirmed) return;
    try {
      await readJson(await authenticatedFetch(`/api/profit-split/movements?group=${movement.group_id}&reason=${encodeURIComponent(String(result.value || ""))}`, { method: "DELETE" }));
      toast.success("ຍົກເລີກແລ້ວ");
      await Promise.all([loadLedger(), reload()]);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "ຍົກເລີກບໍ່ສຳເລັດ");
    }
  };

  if (loading && !data) return <p className="flex items-center gap-2 text-sm font-bold text-slate-500"><LoaderCircle size={16} className="animate-spin" /> ກຳລັງໂຫຼດ...</p>;
  if (error || !data) return <p role="alert" className="rounded-xl bg-rose-50 p-4 text-sm font-bold text-rose-700">{error || "ໂຫຼດຂໍ້ມູນບໍ່ສຳເລັດ"}</p>;
  if (!fund) return <p role="alert" className="rounded-xl bg-rose-50 p-4 text-sm font-bold text-rose-700">ບໍ່ພົບກອງທຶນນີ້ · <Link href="/profit-split" className="underline">ກັບໜ້າແບ່ງກຳໄລ</Link></p>;

  const pendingTransfer = (ledger?.balance?.allocated_lak ?? 0) - (ledger?.balance?.transferred_lak ?? 0);
  const goalRatio = fund.goal_lak ? Math.min(Math.max(balance, 0) / fund.goal_lak, 1) : 0;

  return (
    <div className="space-y-5">
      <PageHeader crumb="ກອງທຶນ" title={fund.name} description={fund.account_label ? `ບັນຊີປາຍທາງ: ${fund.account_label}` : undefined}>
        <ExportButtons onExcel={() => void exportExcel()} onPdf={() => void exportPdf()} onPrint={print} busy={exporting} disabled={!ledger} />
        <button type="button" onClick={toggleTotals} aria-pressed={hideTotals} className="rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-black text-slate-700 hover:bg-slate-50">
          {hideTotals ? "ສະແດງຕົວເລກ" : "ຊ່ອນຕົວເລກ"}
        </button>
      </PageHeader>

      <nav aria-label="ເລືອກກອງທຶນ" className="flex flex-wrap gap-2">
        {data.funds.map((item) => (
          <Link key={item.id} href={`/profit-split/funds/${item.id}`} aria-current={item.id === fundId ? "page" : undefined}
            className={`inline-flex items-center gap-2 rounded-full px-4 py-2 text-sm font-black ${item.id === fundId ? "bg-slate-900 text-white" : "border border-slate-200 bg-white text-slate-700 hover:bg-slate-50"}`}>
            <FundDot color={item.color} /> {item.name}
          </Link>
        ))}
      </nav>

      {ledgerError && <p role="alert" className="rounded-xl bg-rose-50 p-4 text-sm font-bold text-rose-700">{ledgerError}</p>}

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <div className={`rounded-3xl p-5 shadow-sm ${FUND_STYLES[fund.color].chip}`}>
          <p className="text-xs font-bold">ຍອດຄົງເຫຼືອ</p>
          <p className="mt-2 text-2xl font-black">{money(balance)}</p>
          {pendingTransfer > 0 && <p className="mt-1 text-xs font-bold">ໃນນີ້ຍັງບໍ່ໄດ້ໂອນ {plain(pendingTransfer)}</p>}
        </div>
        <Stat label="ແບ່ງກຳໄລເຂົ້າ" value={money(ledger?.balance?.allocated_lak ?? 0)} />
        <Stat label="ເຕີມ/ຍ້າຍເຂົ້າ · ໃຊ້/ຍ້າຍອອກ" value={hideTotals ? HIDDEN : `+${formatNumber(ledger?.balance?.moved_in_lak ?? 0)} · −${formatNumber(ledger?.balance?.moved_out_lak ?? 0)}`} />
        <div className={cardClass}>
          <p className="text-xs font-bold text-slate-500">{fund.goal_lak ? `ເປົ້າໝາຍ ${plain(fund.goal_lak)}` : "ເປົ້າໝາຍ"}</p>
          {fund.goal_lak ? (
            <>
              <p className="mt-2 text-2xl font-black text-slate-900">{hideTotals ? HIDDEN : `${(goalRatio * 100).toLocaleString("en-US", { maximumFractionDigits: 2 })}%`}</p>
              <div className="mt-2 h-2 overflow-hidden rounded-full bg-slate-100"><div className={`h-full ${FUND_STYLES[fund.color].dot}`} style={{ width: `${goalRatio * 100}%` }} /></div>
            </>
          ) : <p className="mt-2 text-sm font-bold text-slate-500">ບໍ່ໄດ້ຕັ້ງ · <Link href="/profit-split/settings" className="underline">ຕັ້ງຄ່າ</Link></p>}
        </div>
      </div>

      <div className="grid gap-5 xl:grid-cols-[minmax(0,1.8fr)_minmax(0,1fr)]">
        <section className="overflow-hidden rounded-3xl border border-slate-100 bg-white shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-5 py-4">
            <h2 className="text-lg font-black text-slate-900">ບັນຊີເຄື່ອນໄຫວ</h2>
            <div className="flex rounded-xl bg-slate-100 p-1" role="radiogroup" aria-label="ກັ່ນຕອງ">
              {([["all", "ທັງໝົດ"], ["in", "ເຂົ້າ"], ["out", "ອອກ"]] as const).map(([value, label]) => (
                <button key={value} type="button" role="radio" aria-checked={filter === value} onClick={() => setFilter(value)}
                  className={`rounded-lg px-3 py-1.5 text-xs font-black ${filter === value ? "bg-white text-slate-900 shadow-sm" : "text-slate-500"}`}>{label}</button>
              ))}
            </div>
          </div>
          {!ledger && !ledgerError ? (
            <p className="flex items-center gap-2 p-5 text-sm font-bold text-slate-500"><LoaderCircle size={16} className="animate-spin" /> ກຳລັງໂຫຼດ...</p>
          ) : visibleRows.length === 0 ? (
            <p className="p-8 text-center text-sm font-bold text-slate-500">ຍັງບໍ່ມີລາຍການ</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[720px] text-sm">
                <thead className="bg-slate-50 text-left text-xs font-black text-slate-600">
                  <tr>
                    <th scope="col" className="px-4 py-3">ວັນທີ</th>
                    <th scope="col" className="px-4 py-3">ປະເພດ</th>
                    <th scope="col" className="px-4 py-3">ລາຍການ</th>
                    <th scope="col" className="px-4 py-3 text-right">ເຂົ້າ</th>
                    <th scope="col" className="px-4 py-3 text-right">ອອກ</th>
                    <th scope="col" className="px-4 py-3 text-right">ຄົງເຫຼືອ</th>
                    <th scope="col" className="px-4 py-3"><span className="sr-only">ຈັດການ</span></th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {visibleRows.map((row) => (
                    <tr key={row.key} className={row.cancelled ? "text-slate-400" : ""}>
                      <td className="whitespace-nowrap px-4 py-3 font-bold">{profitSplitDateLabel(row.date)}</td>
                      <td className="px-4 py-3">
                        <span className={`whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-black ${row.cancelled ? "bg-slate-100 text-slate-500" : KIND_CHIP[row.kind]}`}>
                          {row.kind === "allocation" ? "ແບ່ງເຂົ້າ" : MOVEMENT_LABELS[row.kind]}{row.cancelled ? " · ຍົກເລີກ" : ""}
                        </span>
                      </td>
                      <td className="px-4 py-3">
                        <p className={`font-bold ${row.cancelled ? "line-through" : "text-slate-900"}`}>{row.title}</p>
                        {row.detail && <p className="text-xs font-bold text-slate-500">{row.detail}</p>}
                        {row.pendingTransfer && <p className="text-xs font-bold text-amber-700">ລໍຖ້າໂອນ</p>}
                      </td>
                      <td className={`px-4 py-3 text-right font-black ${row.cancelled ? "line-through" : "text-slate-900"}`}>{row.amount > 0 ? plain(row.amount) : ""}</td>
                      <td className={`px-4 py-3 text-right font-black ${row.cancelled ? "line-through" : "text-rose-700"}`}>{row.amount < 0 ? plain(-row.amount) : ""}</td>
                      <td className="px-4 py-3 text-right font-black text-slate-900">{plain(row.runningBalance)}</td>
                      <td className="whitespace-nowrap px-4 py-3 text-right">
                        {row.slipPath && <SlipButton path={row.slipPath} label="ສະລິບ" />}
                        {row.movement && !row.cancelled && (
                          <button type="button" onClick={() => void cancel(row.movement!)} className="rounded-lg px-2 py-1 text-xs font-black text-rose-700 hover:bg-rose-50">ຍົກເລີກ</button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        <section className={`${cardClass} h-fit space-y-4`}>
          <h2 className="text-lg font-black text-slate-900">ບັນທຶກການເຄື່ອນໄຫວ</h2>
          <div className="grid grid-cols-3 gap-1 rounded-xl bg-slate-100 p-1" role="radiogroup" aria-label="ປະເພດ">
            {FORM_KINDS.map((item) => (
              <button key={item.value} type="button" role="radio" aria-checked={kind === item.value} onClick={() => setKind(item.value)}
                className={`rounded-lg px-2 py-2 text-xs font-black ${kind === item.value ? "bg-white text-slate-900 shadow-sm" : "text-slate-500"}`}>{item.label}</button>
            ))}
          </div>
          {kind === "move" && (
            <label className="block space-y-1.5">
              <span className="text-xs font-bold text-slate-500">ຍ້າຍໄປກອງ</span>
              <select value={targetId} onChange={(event) => setTargetId(event.target.value)} className={inputClass}>
                <option value="">ເລືອກກອງ</option>
                {otherFunds.map((item) => <option key={item.id} value={item.id}>{item.name}{item.is_active ? "" : " (ປິດໃຊ້)"}</option>)}
              </select>
            </label>
          )}
          <label className="block space-y-1.5">
            <span className="text-xs font-bold text-slate-500">ຈຳນວນ (ກີບ){kind !== "deposit" ? ` · ມີ ${plain(balance)}` : ""}</span>
            <input inputMode="numeric" value={amount} placeholder="0"
              onChange={(event) => {
                const digits = event.target.value.replace(/\D/g, "");
                setAmount(digits ? Number(digits).toLocaleString("en-US") : "");
              }} className={`${inputClass} text-right text-base`} />
            {overdraw && <span role="alert" className="text-xs font-bold text-rose-700">ເກີນຍອດຄົງເຫຼືອ</span>}
          </label>
          <label className="block space-y-1.5">
            <span className="text-xs font-bold text-slate-500">ວັນທີ</span>
            <input type="date" value={occurredOn} max={todayInVientiane()} onChange={(event) => setOccurredOn(event.target.value)} className={inputClass} />
          </label>
          <label className="block space-y-1.5">
            <span className="text-xs font-bold text-slate-500">{kind === "deposit" ? "ເງິນມາຈາກໃສ" : kind === "move" ? "ຍ້າຍເພື່ອຫຍັງ" : "ໃຊ້ເພື່ອຫຍັງ"} (ບັງຄັບ)</span>
            <input value={title} maxLength={200} onChange={(event) => setTitle(event.target.value)} className={inputClass} />
          </label>
          <label className="block space-y-1.5">
            <span className="text-xs font-bold text-slate-500">ໝາຍເຫດ (ບໍ່ບັງຄັບ)</span>
            <textarea value={note} maxLength={500} rows={2} onChange={(event) => setNote(event.target.value)} className={inputClass} />
          </label>
          <SlipInput file={slip} onChange={setSlip} disabled={saving} />
          <button type="button" onClick={() => void save()} disabled={!canSave} className={`${primaryButtonClass} w-full justify-center`}>
            {saving && <LoaderCircle size={16} className="animate-spin" />} ບັນທຶກ
          </button>
        </section>
      </div>
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className={cardClass}>
      <p className="text-xs font-bold text-slate-500">{label}</p>
      <p className="mt-2 text-2xl font-black text-slate-900">{value}</p>
    </div>
  );
}
