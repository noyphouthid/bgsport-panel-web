"use client";

import Link from "next/link";
import { useState } from "react";
import type { Department } from "@/lib/personnel";
import { ActiveTag, cardClass, LoadState, matchesStatus, PageHeader, SearchBar, tdClass, thClass, useLoad, type StatusFilter } from "../_components/ui";

export default function DepartmentsPage() {
  const { data, error, loading, reload } = useLoad<{ departments: (Department & { employee_count: number })[] }>("/api/personnel/departments");
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState<StatusFilter>("active");
  const query = search.trim().toLowerCase();
  const rows = (data?.departments ?? []).filter((row) => matchesStatus(row.is_active, status) && `${row.code} ${row.name}`.toLowerCase().includes(query));

  return (
    <div className="space-y-5 text-[var(--theme-foreground)]">
      <PageHeader title="ພະແນກ" note={data && `${data.departments.length} ພະແນກ`} addHref="/personnel/departments/new" addLabel="ເພີ່ມພະແນກ" />
      <LoadState loading={loading} error={error} onRetry={reload} />
      {data && <>
        <SearchBar search={search} onSearch={setSearch} placeholder="ລະຫັດ / ຊື່ພະແນກ" status={status} onStatus={setStatus} />
        <div className={`${cardClass} relative overflow-x-auto`}>
          <table className="w-full min-w-[560px] text-sm">
            <thead className="bg-slate-50 text-slate-500"><tr>
              <th className={thClass}>ລະຫັດ</th><th className={thClass}>ຊື່ພະແນກ</th><th className={`${thClass} text-right`}>ພະນັກງານ</th><th className={thClass}>ສະຖານະ</th><th className={thClass}><span className="sr-only">ຈັດການ</span></th>
            </tr></thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.id} className="border-t border-[var(--theme-border)]">
                  <td className={`${tdClass} font-bold`}>{row.code}</td><td className={tdClass}>{row.name}</td>
                  <td className={`${tdClass} text-right tabular-nums`}>{row.employee_count}</td><td className={tdClass}><ActiveTag active={row.is_active} /></td>
                  <td className={`${tdClass} text-right`}><Link href={`/personnel/departments/${row.id}`} aria-label={`ແກ້ໄຂ ${row.name}`} className="font-bold text-emerald-700 hover:underline">ແກ້ໄຂ</Link></td>
                </tr>
              ))}
              {!rows.length && <tr><td colSpan={5} className="px-4 py-12 text-center text-slate-500">ບໍ່ມີພະແນກໃນລາຍການນີ້</td></tr>}
            </tbody>
          </table>
        </div>
      </>}
    </div>
  );
}
