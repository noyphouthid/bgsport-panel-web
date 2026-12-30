"use client";
import { useState } from "react";
import { Pencil, Plus, Save, X } from "lucide-react";
import toast from "react-hot-toast";
import { authenticatedFetch } from "@/lib/authenticated-fetch";
import { SHIPPING_CARRIER_MIGRATION } from "@/lib/shipping-carriers";
import type { Carrier } from "@/lib/transport-branches";

const control = "min-w-0 flex-1 rounded-xl border border-[var(--theme-border)] bg-[var(--theme-surface)] px-3 py-2.5 text-sm disabled:opacity-50";

export function CarrierManager({ carriers, ready, onChanged, onClose }: { carriers: Carrier[]; ready: boolean; onChanged: () => Promise<void>; onClose: () => void }) {
  const [name, setName] = useState("");
  const [editing, setEditing] = useState<{ id: string; name: string } | null>(null);
  const [saving, setSaving] = useState(false);

  async function send(method: "POST" | "PATCH", body: Record<string, unknown>, done: string) {
    setSaving(true);
    try {
      const response = await authenticatedFetch("/api/shipping-carriers", { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || "ບັນທຶກບໍ່ສຳເລັດ");
      await onChanged();
      toast.success(done);
      return true;
    } catch (cause) {
      toast.error(cause instanceof Error ? cause.message : "ບັນທຶກບໍ່ສຳເລັດ");
      return false;
    } finally {
      setSaving(false);
    }
  }

  return <section aria-label="ຈັດການຂົນສົ່ງ" className="rounded-2xl border border-[var(--theme-border)] bg-[var(--theme-surface)] p-5">
    <div className="flex items-center justify-between gap-3">
      <h2 className="font-bold">ຈັດການຂົນສົ່ງ</h2>
      <button type="button" aria-label="ປິດ" onClick={onClose} className="rounded-xl border p-2"><X size={16}/></button>
    </div>
    {!ready && <p role="alert" className="mt-3 rounded-xl border border-amber-300 p-3 text-sm text-amber-700">ກະລຸນາອັບເດດຖານຂໍ້ມູນກ່ອນ ຈຶ່ງເພີ່ມຂົນສົ່ງໄດ້ ({SHIPPING_CARRIER_MIGRATION})</p>}
    <form className="mt-4 flex flex-wrap gap-2" onSubmit={async (event) => { event.preventDefault(); if (await send("POST", { name }, "ເພີ່ມຂົນສົ່ງແລ້ວ")) setName(""); }}>
      <input aria-label="ຊື່ຂົນສົ່ງໃໝ່" value={name} maxLength={60} disabled={!ready || saving} onChange={(event) => setName(event.target.value)} placeholder="ຊື່ຂົນສົ່ງໃໝ່" className={control}/>
      <button disabled={!ready || saving || !name.trim()} className="inline-flex items-center gap-2 rounded-xl bg-blue-600 px-4 py-2.5 text-sm font-bold text-white disabled:opacity-40"><Plus size={16}/>ເພີ່ມຂົນສົ່ງ</button>
    </form>
    <ul className="mt-4 divide-y divide-[var(--theme-border)]">
      {carriers.map((carrier) => <li key={carrier.id} aria-label={carrier.name} className="flex flex-wrap items-center gap-3 py-3 text-sm">
        {editing?.id === carrier.id ? <form className="flex min-w-0 flex-1 flex-wrap gap-2" onSubmit={async (event) => { event.preventDefault(); if (await send("PATCH", editing, "ບັນທຶກແລ້ວ")) setEditing(null); }}>
          <input autoFocus aria-label="ຊື່ຂົນສົ່ງ" value={editing.name} maxLength={60} disabled={saving} onChange={(event) => setEditing({ ...editing, name: event.target.value })} className={control}/>
          <button aria-label="ບັນທຶກຊື່" disabled={saving || !editing.name.trim() || editing.name.trim() === carrier.name} className="rounded-xl bg-blue-600 px-3 text-white disabled:opacity-40"><Save size={16}/></button>
          <button type="button" aria-label="ຍົກເລີກ" disabled={saving} onClick={() => setEditing(null)} className="rounded-xl border px-3"><X size={16}/></button>
        </form> : <span className={`min-w-0 flex-1 break-words font-bold ${carrier.isActive ? "" : "opacity-50"}`}>{carrier.name}</span>}
        {carrier.isCustom && editing?.id !== carrier.id && <button type="button" aria-label={`ແກ້ຊື່ ${carrier.name}`} disabled={saving} onClick={() => setEditing({ id: carrier.id, name: carrier.name })} className="rounded-xl border p-2 disabled:opacity-40"><Pencil size={16}/></button>}
        <label className="flex items-center gap-2"><input type="checkbox" checked={carrier.isActive} disabled={!ready || saving} onChange={(event) => void send("PATCH", { id: carrier.id, isActive: event.target.checked }, event.target.checked ? "ເປີດໃຊ້ງານແລ້ວ" : "ປິດໃຊ້ງານແລ້ວ")}/>ເປີດໃຊ້ງານ</label>
      </li>)}
    </ul>
    <p className="mt-2 text-xs text-[var(--theme-muted)]">ຂົນສົ່ງທີ່ປິດໃຊ້ງານຈະບໍ່ໃຫ້ເລືອກໃນໃບບິນໃໝ່ ແຕ່ໃບບິນເກົ່າຍັງຄືເກົ່າ. ປ່ຽນຊື່ໄດ້ຈົນກວ່າຈະມີໃບບິນໃຊ້ຊື່ນັ້ນ</p>
  </section>;
}
