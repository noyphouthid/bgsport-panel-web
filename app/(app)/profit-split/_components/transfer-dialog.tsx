"use client";

import { useState } from "react";
import toast from "react-hot-toast";
import Swal from "sweetalert2";
import { LoaderCircle } from "lucide-react";
import { authenticatedFetch } from "@/lib/authenticated-fetch";
import { profitSplitDateLabel } from "./dates";
import { monthLabel, type ProfitSplitLineRow, type ProfitSplitMonth } from "@/lib/profit-split";
import {
  FundDot,
  Modal,
  SlipButton,
  SlipInput,
  formatLak,
  inputClass,
  primaryButtonClass,
  readJson,
  secondaryButtonClass,
  todayInVientiane,
  type FundWithHistory,
} from "./shared";

type Props = {
  month: ProfitSplitMonth;
  /** One fund's share; null records every share of the month not transferred yet. */
  line: ProfitSplitLineRow | null;
  funds: FundWithHistory[];
  onClose: () => void;
  onSaved: () => void;
};

const dateOf = (value: string | null | undefined) =>
  value ? new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Vientiane" }).format(new Date(value)) : todayInVientiane();

export function TransferDialog({ month, line, funds, onClose, onSaved }: Props) {
  const pending = month.lines.filter((item) => !item.transferred_at);
  const fund = line ? funds.find((item) => item.id === line.fund_id) : null;
  const [transferredOn, setTransferredOn] = useState(dateOf(line?.transferred_at));
  const [ref, setRef] = useState(line?.transfer_ref ?? "");
  const [note, setNote] = useState(line?.transfer_note ?? "");
  const [slip, setSlip] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const done = Boolean(line?.transferred_at);

  const save = async () => {
    setBusy(true);
    try {
      const form = new FormData();
      form.set("monthKey", month.month_key);
      if (line) form.set("fundId", line.fund_id);
      form.set("transferredOn", transferredOn);
      form.set("ref", ref);
      form.set("note", note);
      if (slip) form.set("slip", slip);
      await readJson(await authenticatedFetch("/api/profit-split/transfers", { method: "POST", body: form }));
      toast.success(line ? `ບັນທຶກການໂອນ ${line.fund_name} ແລ້ວ` : `ບັນທຶກການໂອນ ${pending.length} ກອງແລ້ວ`);
      onSaved();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "ບັນທຶກບໍ່ສຳເລັດ");
      setBusy(false);
    }
  };

  const undo = async () => {
    if (!line) return;
    const confirmed = await Swal.fire({
      icon: "warning",
      title: "ຍົກເລີກການໂອນ?",
      text: "ລາຍລະອຽດການໂອນ ແລະ ສະລິບຂອງກອງນີ້ຈະຖືກລຶບ",
      showCancelButton: true,
      confirmButtonText: "ຍົກເລີກການໂອນ",
      cancelButtonText: "ບໍ່",
      confirmButtonColor: "#be123c",
    });
    if (!confirmed.isConfirmed) return;
    setBusy(true);
    try {
      await readJson(await authenticatedFetch(`/api/profit-split/transfers?month=${month.month_key}&fund=${line.fund_id}`, { method: "DELETE" }));
      toast.success("ຍົກເລີກການໂອນແລ້ວ");
      onSaved();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "ຍົກເລີກບໍ່ສຳເລັດ");
      setBusy(false);
    }
  };

  const amount = line ? line.amount_lak : pending.reduce((sum, item) => sum + item.amount_lak, 0);

  return (
    <Modal title={line ? `ໂອນ ${line.fund_name} · ${monthLabel(month.month_key)}` : `ໂອນທຸກກອງ · ${monthLabel(month.month_key)}`} labelId="transfer-dialog-title" onClose={onClose}>
      <div className="space-y-4">
        <div className="rounded-2xl bg-slate-50 p-4">
          <p className="text-xs font-bold text-slate-500">ຈຳນວນໂອນ</p>
          <p className="text-2xl font-black text-slate-900">{formatLak(amount)}</p>
          {line ? (
            <p className="mt-1 text-sm font-bold text-slate-600">ບັນຊີປາຍທາງ: {fund?.account_label || "ຍັງບໍ່ໄດ້ຕັ້ງ (ຕັ້ງໄດ້ໃນໜ້າຕັ້ງຄ່າ)"}</p>
          ) : (
            <ul className="mt-2 space-y-1 text-sm font-bold text-slate-700">
              {pending.map((item) => {
                const target = funds.find((candidate) => candidate.id === item.fund_id);
                return (
                  <li key={item.fund_id} className="flex items-center justify-between gap-2">
                    <span className="flex min-w-0 items-center gap-2">{target && <FundDot color={target.color} />}<span className="truncate">{item.fund_name}{target?.account_label ? ` → ${target.account_label}` : ""}</span></span>
                    <span>{formatLak(item.amount_lak)}</span>
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        {done && line && (
          <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-green-200 bg-green-50 px-4 py-3 text-sm font-bold text-green-800">
            ໂອນແລ້ວ {profitSplitDateLabel(line.transferred_at)}
            {line.slip_path && <SlipButton path={line.slip_path} />}
          </div>
        )}

        <label className="block space-y-1.5">
          <span className="text-xs font-bold text-slate-500">ວັນທີໂອນ</span>
          <input type="date" value={transferredOn} max={todayInVientiane()} onChange={(event) => setTransferredOn(event.target.value)} className={inputClass} />
        </label>
        <label className="block space-y-1.5">
          <span className="text-xs font-bold text-slate-500">ເລກອ້າງອີງ (ບໍ່ບັງຄັບ)</span>
          <input value={ref} maxLength={120} onChange={(event) => setRef(event.target.value)} className={inputClass} />
        </label>
        <label className="block space-y-1.5">
          <span className="text-xs font-bold text-slate-500">ໝາຍເຫດ (ບໍ່ບັງຄັບ)</span>
          <textarea value={note} maxLength={500} rows={2} onChange={(event) => setNote(event.target.value)} className={inputClass} />
        </label>
        {line ? (
          <div className="space-y-1.5">
            <SlipInput file={slip} onChange={setSlip} disabled={busy} />
            {done && line.slip_path && !slip && <p className="text-xs font-bold text-slate-500">ບໍ່ເລືອກຮູບໃໝ່ = ໃຊ້ສະລິບເດີມ</p>}
          </div>
        ) : (
          <p className="text-xs font-bold text-slate-500">ໂອນທຸກກອງພ້ອມກັນແນບສະລິບບໍ່ໄດ້ · ແນບໄດ້ເມື່ອເປີດທີລະກອງ</p>
        )}

        <div className="flex flex-wrap justify-end gap-2 pt-1">
          {done && <button type="button" onClick={() => void undo()} disabled={busy} className="mr-auto rounded-xl px-3 py-2.5 text-sm font-black text-rose-700 hover:bg-rose-50 disabled:opacity-40">ຍົກເລີກການໂອນ</button>}
          <button type="button" onClick={onClose} className={secondaryButtonClass}>ປິດ</button>
          <button type="button" onClick={() => void save()} disabled={busy || !transferredOn} className={primaryButtonClass}>
            {busy && <LoaderCircle size={16} className="animate-spin" />} {done ? "ບັນທຶກການແກ້ໄຂ" : "ບັນທຶກວ່າໂອນແລ້ວ"}
          </button>
        </div>
      </div>
    </Modal>
  );
}
