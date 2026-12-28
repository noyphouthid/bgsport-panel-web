"use client";

import Link from "next/link";
import { useState } from "react";
import { formatAmount, isIncomplete, PAY_METHOD_LABELS, type Benefit, type Department, type Employee } from "@/lib/personnel";
import { ActiveTag, cardClass, controlClass, Field, LoadState, matchesStatus, PageHeader, SearchBar, Tag, tdClass, thClass, useLoad, type StatusFilter } from "../_components/ui";

export default function EmployeesPage() {
  const { data, error, loading, reload } = useLoad<{ employees: Employee[]; departments: Department[]; benefits: Benefit[] }>("/api/personnel/employees");
  const [search, setSearch] = useState("");
  const [departmentId, setDepartmentId] = useState("");
  const [status, setStatus] = useState<StatusFilter>("active");
  const query = search.trim().toLowerCase();
  const departments = new Map(data?.departments.map((row) => [row.id, row.name]));
  const benefits = new Map(data?.benefits.map((row) => [row.id, row]));
  const rows = (data?.employees ?? []).filter((row) => matchesStatus(row.is_active, status)
    && (!departmentId || row.department_id === departmentId)
    && `${row.employee_code} ${row.full_name}`.toLowerCase().includes(query));
  const incomplete = (data?.employees ?? []).filter((row) => row.is_active && isIncomplete(row)).length;

  return (
    <div className="space-y-5 text-[var(--theme-foreground)]">
      <PageHeader title="ພະນັກງານ" note={data && `${data.employees.length} ຄົນ`} addHref="/personnel/employees/new" addLabel="ເພີ່ມພະນັກງານ" />
      <LoadState loading={loading} error={error} onRetry={reload} />
      {data && <>
        {incomplete > 0 && <p className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm font-semibold text-amber-800">ມີ {incomplete} ຄົນທີ່ຂໍ້ມູນຍັງບໍ່ຄົບ (ເບີໂທ, ວັນເຂົ້າເຮັດວຽກ, ພະແນກ ຫຼື ວິທີຈ່າຍ). ກົດແກ້ໄຂເພື່ອຕື່ມໃຫ້ຄົບ.</p>}
        <SearchBar search={search} onSearch={setSearch} placeholder="ຊື່ / ລະຫັດ" status={status} onStatus={setStatus}>
          <Field label="ພະແນກ">
            <select value={departmentId} onChange={(event) => setDepartmentId(event.target.value)} className={controlClass}>
              <option value="">ທຸກພະແນກ</option>{data.departments.map((row) => <option key={row.id} value={row.id}>{row.name}</option>)}
            </select>
          </Field>
        </SearchBar>
        <div className={`${cardClass} relative overflow-x-auto`}>
          <table className="w-full min-w-[900px] text-sm">
            <thead className="bg-slate-50 text-slate-500"><tr>
              <th className={thClass}>ຊື່ / ລະຫັດ</th><th className={thClass}>ພະແນກ / ຕຳແໜ່ງ</th><th className={thClass}>ວິທີຈ່າຍ</th><th className={`${thClass} text-right`}>ເງິນເດືອນພື້ນຖານ</th><th className={thClass}>ຜົນປະໂຫຍດປະຈຳ</th><th className={thClass}>ສະຖານະ</th><th className={thClass}><span className="sr-only">ຈັດການ</span></th>
            </tr></thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.id} className="border-t border-[var(--theme-border)]">
                  <td className={tdClass}><div className="font-bold">{row.full_name}</div><div className="text-xs text-slate-500">{row.employee_code}</div></td>
                  <td className={tdClass}><div className="font-semibold">{departments.get(row.department_id ?? "") ?? "-"}</div><div className="text-xs text-slate-500">{row.job_title || "-"}</div></td>
                  <td className={tdClass}><div className="font-semibold">{row.pay_method ? PAY_METHOD_LABELS[row.pay_method] : "-"}</div>{row.pay_method === "transfer" && <div className="text-xs text-slate-500">{row.bank_name}</div>}</td>
                  <td className={`${tdClass} text-right font-bold tabular-nums`}>{formatAmount(row.base_salary)}</td>
                  <td className={tdClass}>{row.benefits.length ? row.benefits.map((item) => {
                    const benefit = benefits.get(item.benefit_id);
                    return <div key={item.benefit_id} className="whitespace-nowrap">{benefit?.name} <span className="tabular-nums">{benefit?.kind === "deduct" ? "−" : "+"}{formatAmount(item.amount)}</span></div>;
                  }) : "-"}</td>
                  <td className={tdClass}><div className="flex flex-col items-start gap-1"><ActiveTag active={row.is_active} />{isIncomplete(row) && <Tag tone="amber">ຂໍ້ມູນບໍ່ຄົບ</Tag>}</div></td>
                  <td className={`${tdClass} text-right`}><Link href={`/personnel/employees/${row.id}`} aria-label={`ແກ້ໄຂ ${row.full_name}`} className="font-bold text-emerald-700 hover:underline">ແກ້ໄຂ</Link></td>
                </tr>
              ))}
              {!rows.length && <tr><td colSpan={7} className="px-4 py-12 text-center text-slate-500">ບໍ່ມີພະນັກງານໃນລາຍການນີ້</td></tr>}
            </tbody>
          </table>
        </div>
      </>}
    </div>
  );
}
