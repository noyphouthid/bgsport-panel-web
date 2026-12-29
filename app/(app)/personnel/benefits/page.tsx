"use client";

import Link from "next/link";
import { useState } from "react";
import { BENEFIT_KIND_LABELS, type Benefit } from "@/lib/personnel";
import { ActiveTag, Card, cardClass, LoadState, matchesStatus, PageHeader, SearchBar, Tag, tdClass, thClass, useLoad, type StatusFilter } from "../_components/ui";

export default function BenefitsPage() {
  const { data, error, loading, reload } = useLoad<{ benefits: Benefit[] }>("/api/personnel/benefits");
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState<StatusFilter>("active");
  const query = search.trim().toLowerCase();
  const rows = (data?.benefits ?? []).filter((row) => matchesStatus(row.is_active, status) && `${row.code} ${row.name}`.toLowerCase().includes(query));

  return (
    <div className="space-y-5 text-[var(--theme-foreground)]">
      <PageHeader title="ຜົນປະໂຫຍດ" note="ລາຍການເພີ່ມ ແລະ ຫັກ ທີ່ໃຊ້ໃນໃບຈ່າຍ" addHref="/personnel/benefits/new" addLabel="ເພີ່ມຜົນປະໂຫຍດ" />
      <LoadState loading={loading} error={error} onRetry={reload} />
      {data && <>
        <SearchBar search={search} onSearch={setSearch} placeholder="ລະຫັດ / ຊື່" status={status} onStatus={setStatus} />
        <div className={`${cardClass} relative overflow-x-auto`}>
          <table className="w-full min-w-[640px] text-sm">
            <thead className="bg-slate-50 text-slate-500"><tr>
              <th className={thClass}>ລະຫັດ</th><th className={thClass}>ຊື່</th><th className={thClass}>ຊະນິດ</th><th className={thClass}>ຄິດໄລ່ອາກອນ</th><th className={thClass}>ສະຖານະ</th><th className={thClass}><span className="sr-only">ຈັດການ</span></th>
            </tr></thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.id} className="border-t border-[var(--theme-border)]">
                  <td className={`${tdClass} font-bold`}>{row.code}</td><td className={tdClass}>{row.name}</td>
                  <td className={tdClass}><Tag tone={row.kind === "add" ? "sky" : "rose"}>{BENEFIT_KIND_LABELS[row.kind]}</Tag></td>
                  <td className={tdClass}>{row.is_taxable ? "ຄິດໄລ່" : "ບໍ່ຄິດໄລ່"}</td><td className={tdClass}><ActiveTag active={row.is_active} /></td>
                  <td className={`${tdClass} text-right`}><Link href={`/personnel/benefits/${row.id}`} aria-label={`ແກ້ໄຂ ${row.name}`} className="font-bold text-emerald-700 hover:underline">ແກ້ໄຂ</Link></td>
                </tr>
              ))}
              {!rows.length && <tr><td colSpan={6} className="px-4 py-12 text-center text-slate-500">ບໍ່ມີຜົນປະໂຫຍດໃນລາຍການນີ້</td></tr>}
            </tbody>
          </table>
        </div>
        <Card title="ອາກອນ ແລະ ປະກັນສັງຄົມ" right={<Tag tone="amber">ຍັງບໍ່ເປີດໃຊ້ · ລໍຖ້າຂຶ້ນທະບຽນຮ້ານ</Tag>}>
          <p className="text-sm text-slate-500">ຕອນນີ້ບໍ່ມີຜົນຕໍ່ໃບຈ່າຍ. ເມື່ອຂຶ້ນທະບຽນຮ້ານແລ້ວ ຈະຄິດໄລ່ອັດຕະໂນມັດ ຫຼື ກອກເອງໄດ້.</p>
        </Card>
      </>}
    </div>
  );
}
