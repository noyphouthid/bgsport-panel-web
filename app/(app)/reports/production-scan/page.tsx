"use client";

import { useState } from "react";
import { BarChart3, ScanLine } from "lucide-react";
import { ScanPanel } from "./_components/scan-panel";
import { SummaryPanel } from "./_components/summary-panel";

type Tab = "scan" | "summary";

const TABS: { key: Tab; label: string; icon: typeof ScanLine }[] = [
  { key: "scan", label: "ສະແກນນັບຍອດ", icon: ScanLine },
  { key: "summary", label: "ສະຫຼຸບຍອດປະຈຳເດືອນ", icon: BarChart3 },
];

export default function ProductionScanReportPage() {
  const [tab, setTab] = useState<Tab>("scan");
  return (
    <div className="space-y-5">
      <header>
        <h1 className="text-2xl font-black text-slate-900">ລາຍງານຍອດວາງຜະລິດ</h1>
        <p className="mt-1 text-sm text-slate-500">ສະແກນ Barcode ໃບສັ່ງຜະລິດເພື່ອນັບຍອດໃຫ້ຝ່າຍຜະລິດ. ແຕ່ລະຂັ້ນ (ວາງ Pattern, ວາງພ້ອມພິມ) ໄດ້ 50% ຂອງຈຳນວນຜືນ.</p>
      </header>
      <nav aria-label="ລາຍງານຍອດວາງຜະລິດ" className="flex flex-wrap gap-2">
        {TABS.map(item => {
          const Icon = item.icon;
          return (
            <button key={item.key} type="button" onClick={() => setTab(item.key)} aria-current={tab === item.key ? "page" : undefined}
              className={`inline-flex items-center gap-2 rounded-xl px-4 py-2.5 text-sm font-black ${tab === item.key ? "bg-slate-900 text-white" : "border border-slate-200 bg-white text-slate-700 hover:bg-slate-50"}`}>
              <Icon size={16} /> {item.label}
            </button>
          );
        })}
      </nav>
      {tab === "scan" ? <ScanPanel /> : <SummaryPanel />}
    </div>
  );
}
