"use client";

import { useState } from "react";
import { Pause, X } from "lucide-react";

const PRESET_REASONS = ["ລໍຖ້າລູກຄ້າຢືນຢັນໄຊ້", "ລາຍຊື່ / ເບີເສື້ອບໍ່ຄົບ", "ລໍຖ້າແບບຈາກກຣາຟິກ", "ລໍຖ້າຜ້າ / ວັດຖຸດິບ"];

export function HoldDialog({ orderLabel, onCancel, onConfirm }: { orderLabel: string; onCancel: () => void; onConfirm: (reason: string) => Promise<void> }) {
  const [reason, setReason] = useState("");
  const [saving, setSaving] = useState(false);
  const trimmed = reason.trim();
  const submit = async () => {
    if (!trimmed || saving) return;
    setSaving(true);
    try { await onConfirm(trimmed); } finally { setSaving(false); }
  };
  return <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4" onClick={onCancel}>
    <div role="dialog" aria-modal="true" aria-labelledby="hold-dialog-title" className="w-full max-w-lg space-y-4 rounded-3xl bg-white p-6 shadow-xl" onClick={event => event.stopPropagation()}>
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 id="hold-dialog-title" className="text-lg font-extrabold text-slate-900">ພັກງານ {orderLabel}</h2>
          <p className="mt-1 text-sm text-slate-500">ງານທີ່ພັກໄວ້ຈະບໍ່ບັງຄິວ — ງານຖັດໄປເລີ່ມໄດ້ທັນທີ. ເມື່ອແກ້ໄຂແລ້ວ ກົດກັບເຂົ້າຄິວ ງານຈະກັບໄປຢູ່ລຳດັບເດີມ.</p>
        </div>
        <button type="button" aria-label="ປິດ" onClick={onCancel} className="rounded-xl p-2 text-slate-500 hover:bg-slate-100"><X size={18} /></button>
      </div>
      <div className="flex flex-wrap gap-2">
        {PRESET_REASONS.map(preset => <button key={preset} type="button" onClick={() => setReason(preset)}
          className={`rounded-xl border px-3 py-2 text-sm font-bold ${trimmed === preset ? "border-amber-400 bg-amber-100 text-amber-900" : "border-amber-200 bg-amber-50 text-amber-800 hover:bg-amber-100"}`}>{preset}</button>)}
      </div>
      <label className="block text-sm font-bold text-slate-700">ເຫດຜົນ
        <textarea value={reason} maxLength={200} rows={3} onChange={event => setReason(event.target.value)} placeholder="ເລືອກດ້ານເທິງ ຫຼື ພິມເຫດຜົນ"
          className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm font-medium text-slate-900 outline-none focus:border-sky-400" />
      </label>
      <div className="flex justify-end gap-2">
        <button type="button" onClick={onCancel} className="rounded-xl border border-slate-200 px-4 py-2.5 text-sm font-black text-slate-700">ຍົກເລີກ</button>
        <button type="button" disabled={!trimmed || saving} onClick={() => void submit()}
          className="inline-flex items-center gap-2 rounded-xl bg-amber-700 px-4 py-2.5 text-sm font-black text-white hover:bg-amber-800 disabled:opacity-40">
          <Pause size={16} />{saving ? "ກຳລັງບັນທຶກ..." : "ພັກງານ"}
        </button>
      </div>
    </div>
  </div>;
}
