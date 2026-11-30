"use client";

import { useEffect, useId, useRef, useState } from "react";
import { CalendarDays, Lock, RotateCcw, X } from "lucide-react";
import { formatKip } from "@/lib/payroll-demo";
import { payrollHistoryError, payrollHistoryMigration, payrollRecloseMigration, payrollRecoveryMigration, payrollToday, type PayrollRunEntry } from "@/lib/payroll-history";

type Props = {
  mode: "month" | "employee";
  description: string;
  employeeCount: number;
  netSalary: number;
  saving: boolean;
  recoverableEmployees?: PayrollRunEntry[];
  onSave: (paymentDate: string, restoredEmployeeIds: string[]) => Promise<void>;
  onClose: () => void;
};

export function PayrollCloseDialog({ mode, description, employeeCount, netSalary, saving, recoverableEmployees = [], onSave, onClose }: Props) {
  const titleId = useId();
  const descriptionId = useId();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [paymentDate, setPaymentDate] = useState("");
  const [restoredEmployeeIds, setRestoredEmployeeIds] = useState<string[]>(() => employeeCount === 0 ? recoverableEmployees.map((employee) => employee.id) : []);
  const [error, setError] = useState<string | null>(null);
  const restoring = mode === "employee";
  const selectedRecoveries = recoverableEmployees.filter((employee) => restoredEmployeeIds.includes(employee.id));
  const totalCount = employeeCount + selectedRecoveries.length;
  const totalSalary = netSalary + selectedRecoveries.reduce((sum, employee) => sum + employee.netSalary, 0);

  useEffect(() => {
    const dialog = dialogRef.current;
    dialog?.showModal();
    return () => dialog?.close();
  }, []);

  const save = async () => {
    if (saving || !paymentDate || totalCount === 0) return;
    setError(null);
    try {
      await onSave(paymentDate, restoredEmployeeIds);
    } catch (err) {
      setError(payrollHistoryError(err, restoring ? payrollRecloseMigration : restoredEmployeeIds.length ? payrollRecoveryMigration : payrollHistoryMigration));
    }
  };

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      aria-describedby={descriptionId}
      onCancel={(event) => { event.preventDefault(); if (!saving) onClose(); }}
      className="fixed inset-0 m-auto max-h-[calc(100dvh-2rem)] w-[calc(100vw-2rem)] max-w-lg overflow-y-auto rounded-3xl border border-slate-200 bg-white text-slate-900 shadow-xl backdrop:bg-slate-900/40"
    >
      <div className="flex items-start justify-between gap-3 border-b border-slate-100 p-5 sm:px-6">
        <div className="min-w-0">
          <h2 id={titleId} className="text-lg font-black">{restoring ? "ປິດຍອດໃໝ່" : "ປິດຍອດເງິນເດືອນ"}</h2>
          <p id={descriptionId} className="mt-1 break-words text-sm font-bold text-slate-500">{description}</p>
        </div>
        <button type="button" aria-label="ປິດ" disabled={saving} onClick={onClose} className="shrink-0 rounded-xl p-2 text-slate-500 hover:bg-slate-100 disabled:opacity-50"><X size={20} /></button>
      </div>
      <form onSubmit={(event) => { event.preventDefault(); void save(); }}>
        <div className="space-y-5 p-5 sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-emerald-50 p-4 text-emerald-800">
            <div><p className="text-xs font-bold">ຍອດຊຳລະສຸດທິ</p><p className="mt-1 text-2xl font-black">{formatKip(totalSalary)}</p></div>
            <span className="rounded-xl bg-white px-3 py-2 text-sm font-black">{totalCount} ຄົນ</span>
          </div>
          <label className="block rounded-2xl border border-slate-200 p-4 text-sm font-bold text-slate-700">
            <span className="mb-3 flex items-center gap-2"><CalendarDays size={18} className="text-emerald-600" />ວັນທີຊຳລະ</span>
            <input type="date" required min="0001-01-01" max="9999-12-31" value={paymentDate} onChange={(event) => setPaymentDate(event.target.value)} disabled={saving} className="w-full min-w-0 rounded-xl border border-slate-200 bg-white px-4 py-3 text-base font-bold outline-none focus:border-emerald-500 focus:ring-4 focus:ring-emerald-100 disabled:opacity-60" />
          </label>
          <button type="button" onClick={() => setPaymentDate(payrollToday())} disabled={saving} className="text-sm font-bold text-emerald-700 hover:underline disabled:opacity-50">ເລືອກວັນທີມື້ນີ້</button>
          {recoverableEmployees.length > 0 && (
            <fieldset disabled={saving} className="space-y-3 rounded-2xl border border-amber-200 bg-amber-50 p-4 disabled:opacity-60">
              <legend className="px-1 text-sm font-black text-amber-800">ກູ້ຄືນລາຍການທີ່ຍົກເລີກ</legend>
              <p className="text-xs font-semibold leading-5 text-amber-800">ເລືອກລາຍການທີ່ຈະນຳກັບມາຊຳລະໃນການປິດຍອດຄັ້ງນີ້</p>
              <div className="max-h-52 space-y-2 overflow-y-auto pr-1">{recoverableEmployees.map((employee) => (
                <label key={employee.id} className="flex items-start gap-3 rounded-xl bg-white p-3 text-sm font-bold text-slate-700">
                  <input type="checkbox" aria-label={`ກູ້ຄືນ ${employee.full_name} ${employee.employee_code}`} checked={restoredEmployeeIds.includes(employee.id)} onChange={(event) => setRestoredEmployeeIds((current) => event.target.checked ? [...current, employee.id] : current.filter((id) => id !== employee.id))} className="mt-1 accent-emerald-600" />
                  <span className="min-w-0 flex-1 break-words">{employee.full_name}<span className="mt-1 block text-xs text-slate-500">{employee.employee_code} · {formatKip(employee.netSalary)}</span></span>
                </label>
              ))}</div>
            </fieldset>
          )}
          <p className="text-sm font-medium leading-6 text-slate-500">{restoring
            ? "ລາຍການນີ້ຈະກັບມາລວມໃນຍອດເງິນເດືອນ ແລະລາຍຈ່າຍຕາມວັນທີຊຳລະທີ່ເລືອກ. ປະຫວັດການຍົກເລີກເກົ່າຈະຍັງຢູ່."
            : "ເລືອກວັນທີຊຳລະກ່ອນຢືນຢັນ. ລະບົບຈະປິດຍອດເດືອນນີ້ ແລະບັນທຶກລາຍຈ່າຍຕາມວັນທີທີ່ເລືອກ."}</p>
          {error && <p role="alert" className="rounded-xl bg-rose-50 p-3 text-sm font-bold text-rose-700">{error}</p>}
        </div>
        <div className="sticky bottom-0 flex flex-wrap justify-end gap-3 border-t border-slate-100 bg-white px-5 py-4 sm:px-6">
          <button type="button" onClick={onClose} disabled={saving} className="rounded-xl border border-slate-200 px-4 py-2.5 text-sm font-black text-slate-700 hover:bg-slate-50 disabled:opacity-50">ຍົກເລີກ</button>
          <button type="submit" disabled={saving || !paymentDate || totalCount === 0} className="inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 py-2.5 text-sm font-black text-white hover:bg-emerald-700 disabled:opacity-50">
            {restoring ? <RotateCcw size={16} /> : <Lock size={16} />}
            {saving ? "ກຳລັງບັນທຶກ..." : restoring ? "ຢືນຢັນປິດຍອດໃໝ່" : "ຢືນຢັນປິດຍອດ"}
          </button>
        </div>
      </form>
    </dialog>
  );
}
