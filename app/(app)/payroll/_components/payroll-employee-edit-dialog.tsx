"use client";

import { useEffect, useId, useRef, useState } from "react";
import { Save, X } from "lucide-react";
import { calculatePayroll, formatKip, type PayrollEmployee } from "@/lib/payroll-demo";
import { payrollHistoryError } from "@/lib/payroll-history";

const sections = [
  {
    label: "ລາຍຮັບ",
    fields: [
      { key: "working_days", label: "ມື້ເຮັດວຽກ" },
      { key: "base_salary", label: "ເງິນເດືອນພື້ນຖານ" },
      { key: "attendance_bonus", label: "ເບ້ຍຂະຫຍັນ" },
      { key: "commission", label: "ຄອມມິດຊັນ" },
      { key: "allowance", label: "ເງິນເພີ່ມ / ຄ່າຊ່ວຍເຫຼືອ" },
    ],
  },
  {
    label: "ຄຳນວນ OT",
    fields: [
      { key: "overtime_rate", label: "ອັດຕາ OT / ຊົ່ວໂມງ (₭)" },
      { key: "overtime_hours", label: "ຊົ່ວໂມງ OT ລວມ" },
    ],
  },
  {
    label: "ລາຍການຫັກ",
    fields: [
      { key: "late_penalty", label: "ຫັກມາສາຍ" },
      { key: "leave_penalty", label: "ຫັກລາຂາດ" },
      { key: "social_security", label: "ປະກັນສັງຄົມ" },
      { key: "tax", label: "ພາສີ" },
      { key: "other_deduction", label: "ລາຍການຫັກອື່ນ" },
    ],
  },
] as const;

const numericFields = sections.flatMap((section) => [...section.fields]);
type NumericKey = (typeof numericFields)[number]["key"];
const maximum = (key: NumericKey) => key === "working_days" ? 2147483647
  : key === "overtime_hours" ? 99999999.99 : 999999999999.99;

type Props = {
  employee: PayrollEmployee;
  monthLabel: string;
  saving: boolean;
  onSave: (employee: PayrollEmployee) => Promise<void>;
  onClose: () => void;
};

export function PayrollEmployeeEditDialog({ employee, monthLabel, saving, onSave, onClose }: Props) {
  const titleId = useId();
  const descriptionId = useId();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [draft, setDraft] = useState(() => {
    const initial = { ...employee };
    for (const { key } of numericFields) initial[key] = Number(employee[key] ?? 0);
    return initial;
  });
  const [error, setError] = useState<string | null>(null);
  const totals = calculatePayroll(draft);
  const changed = numericFields.some(({ key }) => draft[key] !== Number(employee[key] ?? 0));

  useEffect(() => {
    const dialog = dialogRef.current;
    dialog?.showModal();
    return () => dialog?.close();
  }, []);

  const save = async () => {
    if (saving || !changed) return;
    if (numericFields.some(({ key }) => {
      const value = draft[key];
      return !Number.isFinite(value) || value < 0 || value > maximum(key)
        || (key === "working_days" ? !Number.isInteger(value)
          : Math.abs(value * 100 - Math.round(value * 100)) > 0.001);
    })) {
      setError("ກະລຸນາປ້ອນຈຳນວນທີ່ບໍ່ຕິດລົບ ແລະທົດສະນິຍົມບໍ່ເກີນ 2 ຕຳແໜ່ງ; ມື້ເຮັດວຽກຕ້ອງເປັນຈຳນວນເຕັມ");
      return;
    }
    setError(null);
    try {
      await onSave(draft);
    } catch (err) {
      setError(payrollHistoryError(err));
    }
  };

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      aria-describedby={descriptionId}
      onCancel={(event) => { event.preventDefault(); if (!saving) onClose(); }}
      className="fixed inset-0 m-auto max-h-[calc(100dvh-2rem)] w-[calc(100vw-2rem)] max-w-2xl overflow-y-auto rounded-3xl border border-slate-200 bg-white text-slate-900 shadow-xl backdrop:bg-slate-900/40"
    >
      <div className="sticky top-0 z-10 flex items-start justify-between gap-4 border-b border-slate-100 bg-white px-5 py-4 sm:px-6">
        <div className="min-w-0">
          <h2 id={titleId} className="text-lg font-black">ແກ້ໄຂເງິນເດືອນ</h2>
          <p id={descriptionId} className="mt-1 break-words text-sm font-bold text-slate-500">
            {employee.full_name} · {employee.employee_code} · {monthLabel}
          </p>
        </div>
        <button type="button" aria-label="ປິດ" disabled={saving} onClick={onClose} className="shrink-0 rounded-xl p-2 text-slate-500 hover:bg-slate-100 disabled:opacity-50">
          <X size={20} />
        </button>
      </div>

      <form onSubmit={(event) => { event.preventDefault(); void save(); }}>
        <fieldset disabled={saving} className="min-w-0 space-y-6 p-5 disabled:opacity-60 sm:p-6">
          {sections.map((section) => (
            <section key={section.label} className="space-y-3">
              <h3 className="font-black text-slate-700">{section.label}</h3>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                {section.fields.map(({ key, label }) => (
                  <label key={key} className="min-w-0 text-sm font-bold text-slate-700">
                    <span className="mb-2 block">{label}</span>
                    <input
                      type="number"
                      min={0}
                      max={maximum(key)}
                      step={key === "working_days" ? 1 : 0.01}
                      required
                      value={draft[key]}
                      onChange={(event) => setDraft((current) => ({ ...current, [key]: Number(event.target.value) }))}
                      className="w-full min-w-0 rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm font-bold outline-none focus:border-emerald-500 focus:ring-4 focus:ring-emerald-100"
                    />
                  </label>
                ))}
              </div>
              {section.label === "ຄຳນວນ OT" && (
                <p aria-live="polite" className="rounded-xl bg-violet-50 p-3 text-sm font-bold text-violet-700">
                  OT {draft.overtime_hours} ຊົ່ວໂມງ × {formatKip(draft.overtime_rate)} = {formatKip(totals.overtimePay)}
                </p>
              )}
            </section>
          ))}

          <div aria-live="polite" className="grid grid-cols-1 gap-3 rounded-2xl bg-slate-50 p-4 sm:grid-cols-3">
            <div><p className="text-xs font-bold text-slate-500">ລາຍຮັບລວມ</p><p className="mt-2 font-black">{formatKip(totals.grossIncome)}</p></div>
            <div><p className="text-xs font-bold text-slate-500">ລາຍການຫັກລວມ</p><p className="mt-2 font-black text-rose-600">{formatKip(totals.totalDeduction)}</p></div>
            <div><p className="text-xs font-bold text-slate-500">ຮັບສຸດທິ</p><p className="mt-2 text-lg font-black text-emerald-700">{formatKip(totals.netSalary)}</p></div>
          </div>
          {error && <p role="alert" className="rounded-xl bg-rose-50 p-3 text-sm font-bold text-rose-700">{error}</p>}
        </fieldset>

        <div className="sticky bottom-0 flex flex-wrap justify-end gap-3 border-t border-slate-100 bg-white px-5 py-4 sm:px-6">
          <button type="button" onClick={onClose} disabled={saving} className="rounded-xl border border-slate-200 px-4 py-2.5 text-sm font-black text-slate-700 hover:bg-slate-50 disabled:opacity-50">ຍົກເລີກ</button>
          <button type="submit" disabled={saving || !changed} className="inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 py-2.5 text-sm font-black text-white hover:bg-emerald-700 disabled:opacity-50">
            <Save size={16} />
            {saving ? "ກຳລັງບັນທຶກ..." : "ບັນທຶກການແກ້ໄຂ"}
          </button>
        </div>
      </form>
    </dialog>
  );
}
