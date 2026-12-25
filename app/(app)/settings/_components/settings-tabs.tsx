"use client";
import Link from "next/link";
import { useViewerProfile } from "@/lib/viewer-profile";

const TABS = [
  ["shop", "ຂໍ້ມູນຮ້ານ"],
  ["collars", "ລາຍການຄໍເສື້ອບວກເພີ່ມ"],
  ["production-collars", "ເພີ່ມຄໍເສື້ອ"],
  ["work-categories", "ປະເພດງານ"],
];
// Money settings are superadmin only, like the page itself.
const SUPERADMIN_TABS = [["bank-accounts", "ບັນຊີເງິນສົດ-ທະນາຄານ"]];

export function SettingsTabs({ active }: { active: string }) {
  const viewer = useViewerProfile();
  const tabs = viewer?.role === "superadmin" ? [...TABS, ...SUPERADMIN_TABS] : TABS;
  return (
    <nav aria-label="ຕັ້ງຄ່າເອກະສານ" className="flex flex-wrap gap-2">
      {tabs.map(([key, label]) => (
        <Link key={key} href={`/settings/${key}`} aria-current={active === key ? "page" : undefined} className={`rounded-xl border px-4 py-2 text-sm ${active === key ? "bg-blue-600 font-bold text-white" : ""}`}>
          {label}
        </Link>
      ))}
    </nav>
  );
}
