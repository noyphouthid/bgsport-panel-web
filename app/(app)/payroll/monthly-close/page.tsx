"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import toast from "react-hot-toast";
import { Ban, CalendarRange, Lock, Pencil, RotateCcw, Unlock } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { calculatePayroll, formatKip, payrollMonthOptions, type PayrollEmployee } from "@/lib/payroll-demo";

import { payrollCancellationMigration, payrollHistoryError, payrollHistoryMonthOptions, payrollRecoverableEmployees, payrollRunRows, type PayrollRunEntry } from "@/lib/payroll-history";
import { usePayrollHistory, usePayrollMonth } from "@/lib/use-payroll-history";
import { PayrollEmployeeEditDialog } from "../_components/payroll-employee-edit-dialog";
import { PayrollCloseDialog } from "../_components/payroll-close-dialog";

const closeSteps = [
  "ກວດເວລາເຮັດວຽກ ແລະ ຂໍ້ມູນຂາດ-ລາ",
  "ກວດຄ່າ OT, ເບ້ຍຂະຫຍັນ ແລະ ຄອມມິດຊັນ",
  "ກວດລາຍການຫັກ ແລະ ລາຍການຄ້າງອະນຸມັດ",
  "ອອກໃບສະຫຼຸບ ແລະ ລັອກເດືອນ",
];

export default function PayrollMonthlyClosePage() {
  const [selectedMonth, setSelectedMonth] = usePayrollMonth();
  const history = usePayrollHistory(selectedMonth, undefined, true);
  const [saving, setSaving] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [closingMonth, setClosingMonth] = useState(false);
  const [editingEmployee, setEditingEmployee] = useState<PayrollEmployee | null>(null);
  const [cancellingEmployeeId, setCancellingEmployeeId] = useState<string | null>(null);
  const [reclosingEmployee, setReclosingEmployee] = useState<PayrollRunEntry | null>(null);
  const locked = history.data?.period?.status === "closed";
  const loading = history.loading;
  const errorMessage = history.error || actionError;
  const monthOptions = payrollHistoryMonthOptions(payrollMonthOptions, history.periods, selectedMonth);
  const selectedMonthMeta = monthOptions.find((month) => month.value === selectedMonth) ?? payrollMonthOptions[0];

  const draftEmployees = history.data?.period?.draft_employees ?? history.data?.templates ?? [];
  const employeeRows = useMemo(() => !history.data ? [] : locked ? payrollRunRows(history.data.run)
    : draftEmployees.filter((employee) => employee.is_active).map(calculatePayroll), [history.data, locked, draftEmployees]);
  const recoverableEmployees = useMemo(() => payrollRecoverableEmployees(history.data).map((employee) => calculatePayroll({ ...employee, is_active: true })), [history.data]);
  const recoverableIds = new Set(recoverableEmployees.map((employee) => employee.id));
  const cancelledDraftRows = history.data?.run?.entries.filter((employee) => recoverableIds.has(employee.id)) ?? [];
  const tableRows: PayrollRunEntry[] = locked ? history.data?.run?.entries ?? [] : [...employeeRows, ...cancelledDraftRows];
  const summary = useMemo(() => employeeRows.reduce((acc, employee) => ({
    employeeCount: acc.employeeCount + 1, netSalary: acc.netSalary + employee.netSalary,
    totalDeduction: acc.totalDeduction + employee.totalDeduction,
  }), { employeeCount: 0, netSalary: 0, totalDeduction: 0 }), [employeeRows]);

  const handleSaveEmployee = async (employee: PayrollEmployee) => {
    if (loading || saving || locked || history.error || !history.data) return;
    setSaving(true);
    setActionError(null);
    try {
      const { error } = await supabase.rpc("save_payroll_month_employees", {
        p_month_key: selectedMonth, p_employees: [employee],
      });
      if (error) throw error;
      toast.success("ບັນທຶກການແກ້ໄຂເງິນເດືອນແລ້ວ");
      setEditingEmployee(null);
      history.refresh();
    } finally {
      setSaving(false);
    }
  };

  const handleCloseMonth = async (paymentDate: string, restoredEmployeeIds: string[]) => {
    if (loading || saving || locked || history.error || !history.data) return;
    if (!employeeRows.length && !restoredEmployeeIds.length) { toast.error("ຍັງບໍ່ມີພະນັກງານທີ່ເປີດໃຊ້"); return; }
    if (!paymentDate) { toast.error("ກະລຸນາເລືອກວັນຈ່າຍ"); return; }
    setSaving(true);
    setActionError(null);
    try {
      const { error } = restoredEmployeeIds.length
        ? await supabase.rpc("close_payroll_month_with_restored_employees", {
          p_month_key: selectedMonth, p_payment_date: paymentDate, p_expected_employees: draftEmployees,
          p_expected_run_id: history.data.run?.id, p_restore_employee_ids: restoredEmployeeIds,
        })
        : await supabase.rpc("close_payroll_month", { p_month_key: selectedMonth, p_payment_date: paymentDate, p_expected_employees: draftEmployees });
      if (error) throw error;
      toast.success(`ບັນທຶກປິດຍອດ ${selectedMonthMeta.label} ແລ້ວ`);
      setClosingMonth(false);
      history.refresh();
    } finally { setSaving(false); }
  };
  const handleRecloseEmployee = async (date: string) => {
    if (loading || saving || !locked || history.error || !history.data?.run || !reclosingEmployee?.cancelled_at) return;
    setSaving(true);
    setActionError(null);
    try {
      const { error } = await supabase.rpc("reclose_payroll_run_employee", {
        p_month_key: selectedMonth, p_expected_run_id: history.data.run.id,
        p_employee_id: reclosingEmployee.id, p_payment_date: date,
      });
      if (error) throw error;
      toast.success(`ປິດຍອດໃໝ່ ${reclosingEmployee.full_name} ແລ້ວ`);
      setReclosingEmployee(null);
      history.refresh();
    } finally {
      setSaving(false);
    }
  };
  const handleCancelEmployee = async (employee: PayrollRunEntry) => {
    if (loading || saving || !locked || history.error || !history.data?.run || employee.cancelled_at) return;
    if (!window.confirm(`ຢືນຢັນຍົກເລີກເງິນເດືອນ ${employee.full_name} (${employee.employee_code}) ຂອງ ${selectedMonthMeta.label} ຈຳນວນ ${formatKip(employee.netSalary)}? ລາຍການນີ້ຈະບໍ່ລວມໃນຍອດຈ່າຍ ແລະລາຍຈ່າຍຂອງເດືອນນີ້. ສຳເນົາເກົ່າຈະຍັງຢູ່ໃນປະຫວັດ.`)) return;
    setSaving(true);
    setCancellingEmployeeId(employee.id);
    setActionError(null);
    try {
      const { error } = await supabase.rpc("cancel_payroll_run_employee", {
        p_month_key: selectedMonth, p_expected_run_id: history.data.run.id, p_employee_id: employee.id,
      });
      if (error) throw error;
      toast.success(`ຍົກເລີກເງິນເດືອນ ${employee.full_name} ແລ້ວ`);
      history.refresh();
    } catch (error) {
      setActionError(payrollHistoryError(error, payrollCancellationMigration));
    } finally {
      setSaving(false);
      setCancellingEmployeeId(null);
    }
  };
  const handleReopen = async () => {
    if (loading || saving || !locked) return;
    if (!window.confirm(`ເປີດ ${selectedMonthMeta.label} ເພື່ອແກ້ໄຂ? ສຳເນົາເກົ່າຈະຍັງຢູ່; ປິດຍອດຄັ້ງຕໍ່ໄປຈະສ້າງສຳເນົາໃໝ່.`)) return;
    setSaving(true);
    setActionError(null);
    try {
      const { error } = await supabase.rpc("reopen_payroll_month", { p_month_key: selectedMonth });
      if (error) throw error;
      toast.success("ເປີດເດືອນນີ້ອີກຄັ້ງແລ້ວ");
      history.refresh();
    } catch (error) { setActionError(payrollHistoryError(error)); }
    finally { setSaving(false); }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
        <div>
          <h1 className="text-2xl font-black text-slate-900">ປິດຍອດເງິນເດືອນພະນັກງານ</h1>
          <p className="mt-1 text-sm font-medium text-slate-500">
            ບັນທຶກວັນຈ່າຍ ແລະເກັບສຳເນົາເງິນເດືອນຂອງເດືອນນີ້ໄວ້ສຳລັບລາຍງານຍ້ອນຫຼັງ
          </p>
        </div>

        <div className="flex flex-col gap-3 sm:flex-row">
          <select
            value={selectedMonth}
            onChange={(event) => { setSelectedMonth(event.target.value); setActionError(null); setEditingEmployee(null); setReclosingEmployee(null); setClosingMonth(false); }}
            disabled={saving}
            aria-label="ເດືອນເງິນເດືອນ"
            className="rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-bold text-slate-700 outline-none focus:border-blue-400"
          >
            {monthOptions.map((month) => (
              <option key={month.value} value={month.value}>
                {month.label}
              </option>
            ))}
          </select>

          {locked ? (
            <button
              onClick={() => void handleReopen()}
              disabled={loading || saving || Boolean(history.error)}
              className="inline-flex items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm font-black text-slate-700 transition hover:bg-slate-50"
            >
              <Unlock size={16} />
              ເປີດເດືອນນີ້ອີກຄັ້ງ
            </button>
          ) : (
            <button
              onClick={() => { setActionError(null); setClosingMonth(true); }}
              disabled={loading || saving || Boolean(history.error) || (employeeRows.length === 0 && recoverableEmployees.length === 0)}
              className="inline-flex items-center justify-center gap-2 rounded-xl bg-slate-900 px-4 py-2.5 text-sm font-black text-white transition hover:bg-slate-800"
            >
              <Lock size={16} />
              {saving ? "ກຳລັງບັນທຶກ..." : "ຢືນຢັນປິດຍອດ"}
            </button>
          )}
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-slate-200 bg-white p-4">
        <div className="flex gap-4 text-sm font-bold"><Link href={`/payroll?month=${selectedMonth}`} className="text-slate-700 hover:underline">ແກ້ໄຂເງິນເດືອນ</Link><Link href={`/reports/payroll?month=${selectedMonth}`} className="text-emerald-700 hover:underline">ເບິ່ງປະຫວັດລາຍເດືອນ</Link><button onClick={() => { setActionError(null); history.refresh(); }} disabled={saving} className="text-slate-600">ໂຫຼດຄືນ</button></div>
      </div>
      {history.data?.run && <p className="rounded-2xl bg-emerald-50 p-4 text-sm font-semibold text-emerald-700">ສຳເນົາ {history.data.run.revision} · ວັນທີຊຳລະ {history.data.run.payment_date} · ປິດຍອດໂດຍ {history.data.run.closed_by_name}{!locked ? " · ເປີດແກ້ໄຂຢູ່; ສຳເນົາເກົ່າຍັງຢູ່ໃນລາຍງານ" : ""}</p>}
      {!locked && recoverableEmployees.length > 0 && (
        <div className="rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm font-semibold leading-6 text-amber-800">
          <p className="font-black">ພົບ {recoverableEmployees.length} ລາຍການທີ່ຍົກເລີກ ແລະເດືອນນີ້ເປີດແກ້ໄຂຢູ່</p>
          <p>ລາຍການເຫຼົ່ານີ້ຍັງບໍ່ລວມໃນຍອດຊຳລະ. ກົດປິດຍອດ ເພື່ອເລືອກລາຍການທີ່ຈະກູ້ຄືນ ແລະວັນທີຊຳລະກ່ອນຢືນຢັນ.</p>
        </div>
      )}

      {errorMessage ? (
        <div role="alert" className="rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm font-bold text-amber-700">
          {errorMessage}
        </div>
      ) : null}

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-4">
        <div className="rounded-2xl border border-slate-100 bg-white p-5 shadow-sm">
          <div className="text-sm font-bold text-slate-500">ເງິນສຸດທິທັງເດືອນ</div>
          <div className="mt-2 text-2xl font-black text-slate-900">{formatKip(summary.netSalary)}</div>
        </div>
        <div className="rounded-2xl border border-slate-100 bg-white p-5 shadow-sm">
          <div className="text-sm font-bold text-slate-500">ລາຍການຫັກລວມ</div>
          <div className="mt-2 text-2xl font-black text-slate-900">{formatKip(summary.totalDeduction)}</div>
        </div>
        <div className="rounded-2xl border border-slate-100 bg-white p-5 shadow-sm">
          <div className="text-sm font-bold text-slate-500">ພະນັກງານທັງໝົດ</div>
          <div className="mt-2 text-2xl font-black text-emerald-700">{summary.employeeCount} ຄົນ</div>
        </div>
        <div className="rounded-2xl border border-slate-100 bg-white p-5 shadow-sm">
          <div className="text-sm font-bold text-slate-500">ສະຖານະເດືອນ</div>
          <div className="mt-2 text-lg font-black text-slate-900">
            {loading ? "ກຳລັງໂຫຼດ..." : locked ? "ປິດຍອດແລ້ວ" : "ຍັງບໍ່ປິດຍອດ"}
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-[0.95fr_1.05fr]">
        <div className="space-y-6">
          <div className="rounded-3xl border border-slate-100 bg-white p-5 shadow-sm">
            <div className="flex items-center gap-3">
              <div className="rounded-2xl bg-blue-100 p-3 text-blue-700">
                <CalendarRange size={20} />
              </div>
              <div>
                <h2 className="text-lg font-black text-slate-900">ແຜນງານກ່ອນປິດຍອດ</h2>
                <p className="text-sm font-medium text-slate-500">ເຮັດຄົບຕາມລາຍການນີ້ກ່ອນຢືນຢັນປິດເດືອນ</p>
              </div>
            </div>

            <div className="mt-5 space-y-3">
              {closeSteps.map((step, index) => (
                <div key={step} className="flex items-start gap-3 rounded-2xl bg-slate-50 px-4 py-3">
                  <div className="mt-0.5 flex h-7 w-7 items-center justify-center rounded-full bg-slate-900 text-xs font-black text-white">
                    {index + 1}
                  </div>
                  <div className="text-sm font-semibold text-slate-600">{step}</div>
                </div>
              ))}
            </div>
          </div>

        </div>

        <div className="rounded-3xl border border-slate-100 bg-white shadow-sm">
          <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4">
            <div>
              <h2 className="text-lg font-black text-slate-900">{locked ? "ລາຍການທີ່ປິດຍອດແລ້ວ" : "ລາຍການກ່ອນປິດເດືອນ"}</h2>
              <p className="text-sm font-medium text-slate-500">ກວດຄວາມພ້ອມຂອງພະນັກງານແຕ່ລະຄົນ</p>
            </div>
            <div className="rounded-2xl bg-slate-100 px-3 py-2 text-xs font-black text-slate-600">
              {selectedMonthMeta.label}
            </div>
          </div>

          {locked && (
            <p className="mx-5 mt-4 rounded-xl bg-amber-50 p-3 text-sm font-semibold text-amber-700">
              ເປີດເດືອນນີ້ອີກຄັ້ງກ່ອນແກ້ໄຂເງິນເດືອນ ແລ້ວປິດຍອດໃໝ່ເພື່ອບັນທຶກສຳເນົາໃໝ່
              <span className="mt-1 block">ຍົກເລີກລາຍການລາຍຄົນໄດ້ທີ່ເຄື່ອງມື; ລາຍການທີ່ຍົກເລີກຈະບໍ່ລວມໃນຍອດຈ່າຍ</span>
              <span className="mt-1 block">ລາຍການທີ່ຍົກເລີກແລ້ວ ສາມາດເລືອກວັນທີຊຳລະ ແລະປິດຍອດໃໝ່ໄດ້</span>
            </p>
          )}

          <div className="overflow-x-auto">
            <table className="min-w-full text-sm">
              <thead className="bg-slate-50 text-left text-slate-500">
                <tr>
                  <th className="px-5 py-3 font-bold">ພະນັກງານ</th>
                  <th className="px-5 py-3 font-bold">ພະແນກ</th>
                  <th className="px-5 py-3 font-bold">ເງິນສຸດທິ</th>
                  <th className="px-5 py-3 text-right font-bold">ເຄື່ອງມື</th>
                </tr>
              </thead>
              <tbody>
                {!loading && tableRows.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="px-5 py-12 text-center text-sm font-bold text-slate-400">
                      ຍັງບໍ່ມີພະນັກງານທີ່ເປີດໃຊ້
                    </td>
                  </tr>
                ) : null}
                {tableRows.map((employee) => (
                  <tr key={employee.id} className={`border-t border-slate-100 ${employee.cancelled_at ? "bg-rose-50/50" : ""}`}>
                    <td className="px-5 py-4">
                      <div className="font-black text-slate-900">{employee.full_name}</div>
                      <div className="text-xs font-semibold text-slate-500">{employee.employee_code}</div>
                      {locked && <p className="mt-1 text-xs font-semibold text-slate-500">ວັນທີຊຳລະ {employee.payment_date ?? history.data?.run?.payment_date}</p>}
                      {!employee.cancelled_at && employee.reclosed_at && <p className="mt-1 text-xs font-bold text-emerald-700">ປິດຍອດໃໝ່ໂດຍ {employee.reclosed_by_name}</p>}
                      {employee.cancelled_at && (
                        <div className="mt-2 space-y-1 text-xs font-bold text-rose-700">
                          <p>ຍົກເລີກແລ້ວ</p>
                          <p>ໂດຍ {employee.cancelled_by_name} · {new Date(employee.cancelled_at).toLocaleString("en-GB", { timeZone: "Asia/Vientiane" })}</p>
                        </div>
                      )}
                    </td>
                    <td className="px-5 py-4 font-semibold text-slate-600">{employee.department}</td>
                    <td className={`px-5 py-4 font-black ${employee.cancelled_at ? "text-slate-400 line-through" : "text-slate-900"}`}>{formatKip(employee.netSalary)}</td>
                    <td className="px-5 py-4 text-right">
                      <div className="flex flex-wrap justify-end gap-2">
                        <button
                          type="button"
                          aria-label={`ແກ້ໄຂເງິນເດືອນ ${employee.full_name}`}
                          title={locked ? "ເປີດເດືອນນີ້ອີກຄັ້ງກ່ອນແກ້ໄຂ" : "ແກ້ໄຂເງິນເດືອນ"}
                          disabled={locked || Boolean(employee.cancelled_at) || loading || saving || Boolean(history.error)}
                          onClick={() => setEditingEmployee(draftEmployees.find((draft) => draft.id === employee.id) ?? null)}
                          className="inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-xl border border-blue-200 bg-blue-50 px-3 py-2 text-xs font-black text-blue-700 transition hover:bg-blue-100 disabled:cursor-not-allowed disabled:opacity-50"
                        >
                          <Pencil size={14} />
                          ແກ້ໄຂ
                        </button>
                        {locked && !employee.cancelled_at && (
                          <button
                            type="button"
                            aria-label={`ຍົກເລີກເງິນເດືອນ ${employee.full_name}`}
                            disabled={loading || saving || Boolean(history.error)}
                            onClick={() => void handleCancelEmployee(employee)}
                            className="inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-black text-rose-700 transition hover:bg-rose-100 disabled:cursor-not-allowed disabled:opacity-50"
                          >
                            <Ban size={14} />
                            {cancellingEmployeeId === employee.id ? "ກຳລັງຍົກເລີກ..." : "ຍົກເລີກ"}
                          </button>
                        )}
                        {locked && employee.cancelled_at && (
                          <button type="button" aria-label={`ປິດຍອດໃໝ່ ${employee.full_name}`} disabled={loading || saving || Boolean(history.error)} onClick={() => setReclosingEmployee(employee)} className="inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-black text-emerald-700 transition hover:bg-emerald-100 disabled:cursor-not-allowed disabled:opacity-50">
                            <RotateCcw size={14} />ປິດຍອດໃໝ່
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
      {editingEmployee && !locked && !loading && !history.error && (
        <PayrollEmployeeEditDialog
          key={`${selectedMonth}:${editingEmployee.id}`}
          employee={editingEmployee}
          monthLabel={selectedMonthMeta.label}
          saving={saving}
          onSave={handleSaveEmployee}
          onClose={() => setEditingEmployee(null)}
        />
      )}
      {reclosingEmployee && locked && !loading && !history.error && (
        <PayrollCloseDialog key={`${selectedMonth}:${reclosingEmployee.id}`} mode="employee" description={`${reclosingEmployee.full_name} · ${reclosingEmployee.employee_code} · ${selectedMonthMeta.label}`} employeeCount={1} netSalary={reclosingEmployee.netSalary} saving={saving} onSave={handleRecloseEmployee} onClose={() => setReclosingEmployee(null)} />
      )}
      {closingMonth && !locked && !loading && !history.error && (
        <PayrollCloseDialog key={selectedMonth} mode="month" description={selectedMonthMeta.label} employeeCount={summary.employeeCount} netSalary={summary.netSalary} recoverableEmployees={recoverableEmployees} saving={saving} onSave={handleCloseMonth} onClose={() => setClosingMonth(false)} />
      )}
    </div>
  );
}
