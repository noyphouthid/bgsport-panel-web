"use client";
import Link from "next/link";
import { canAccessPath } from "@/lib/access-control";
import { useViewerProfile } from "@/lib/viewer-profile";

const TABS = [
  ["shop", "ຂໍ້ມູນຮ້ານ"],
  ["collars", "ລາຍການຄໍເສື້ອບວກເພີ່ມ"],
  ["production-collars", "ເພີ່ມຄໍເສື້ອ"],
  ["work-categories", "ປະເພດງານ"],
  ["shipping-branches", "ຈັດການຂໍ້ມູນການຈັດສົ່ງ"],
  ["bank-accounts", "ບັນຊີເງິນສົດ-ທະນາຄານ"],
  ["delivery-locations", "ກວດເມືອງ-ແຂວງຈັດສົ່ງ"],
];

export function SettingsTabs({ active }: { active: string }) {
  const viewer = useViewerProfile();
  // Only the pages this user may open, including grants from /users/permissions.
  const tabs = TABS.filter(([key]) => viewer && canAccessPath(`/settings/${key}`, viewer.role, viewer.permission_settings));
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
