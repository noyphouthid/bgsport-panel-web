"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { Banknote, Landmark, Pencil, Plus, Save, X } from "lucide-react";
import toast from "react-hot-toast";
import { SettingsTabs } from "../_components/settings-tabs";
import { authenticatedFetch } from "@/lib/authenticated-fetch";
import { useUnsavedChangesGuard } from "@/lib/use-unsaved-changes-guard";
import { KIND_LABELS, type MoneyAccount, type MoneyAccountInput } from "@/lib/money-accounts";

const control = "mt-1 w-full rounded-xl border border-[var(--theme-border)] bg-[var(--theme-surface)] px-3 py-2.5 text-sm disabled:opacity-50";
type Draft = MoneyAccountInput & { id?: string };
const EMPTY: Draft = { kind: "bank", name: "", bank_name: "", account_number: "", account_holder: "", note: "", sort_order: 100, is_active: true };

async function readJson<T>(response: Response): Promise<T> {
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error((body as { error?: string }).error || "ເກີດຂໍ້ຜິດພາດ");
  return body as T;
}

export default function BankAccountsSettingsPage() {
  const [rows, setRows] = useState<MoneyAccount[]>([]);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const pageRef = useRef<HTMLDivElement | null>(null);
  const { markClean } = useUnsavedChangesGuard({ scopeRef: pageRef, enabled: !!draft });

  const load = useCallback(async () => {
    setLoading(true); setError("");
    try {
      setRows((await readJson<{ accounts: MoneyAccount[] }>(await authenticatedFetch("/api/money/accounts"))).accounts);
    } catch (err) {
      setError(err instanceof Error ? err.message : "ໂຫຼດຂໍ້ມູນບໍ່ສຳເລັດ");
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => {
    const timer = setTimeout(() => { void load(); }, 0);
    return () => clearTimeout(timer);
  }, [load]);

  const patch = (fields: Partial<Draft>) => setDraft((current) => (current ? { ...current, ...fields } : null));

  async function save() {
    if (!draft || saving) return;
    if (!draft.name.trim()) return toast.error("ກະລຸນາປ້ອນຊື່ບັນຊີ");
    if (draft.kind === "bank" && !draft.bank_name?.trim()) return toast.error("ກະລຸນາປ້ອນຊື່ທະນາຄານ");
    setSaving(true);
    try {
      await readJson(await authenticatedFetch("/api/money/accounts", {
        method: draft.id ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(draft),
      }));
      markClean(); setDraft(null); toast.success("ບັນທຶກບັນຊີແລ້ວ"); await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "ບັນທຶກບໍ່ສຳເລັດ");
    } finally {
      setSaving(false);
    }
  }

  return <div ref={pageRef} className="space-y-5 text-[var(--theme-foreground)]">
    <header className="flex flex-wrap items-start justify-between gap-4">
      <div>
        <h1 className="flex items-center gap-2 text-2xl font-bold"><Landmark size={24}/>ບັນຊີເງິນສົດ-ທະນາຄານ</h1>
        <p className="mt-2 text-sm text-[var(--theme-muted)]">ບັນຊີທີ່ຮ້ານຮັບເງິນເຂົ້າ: ເງິນສົດ ແລະ ບັນຊີທະນາຄານແຕ່ລະບັນຊີ. ໃຊ້ໃນໜ້າ ຍອດເງິນສົດ-ເງິນໂອນ</p>
      </div>
      <button disabled={loading || !!error || saving || !!draft} onClick={() => setDraft({ ...EMPTY })} className="inline-flex items-center gap-2 rounded-xl bg-blue-600 px-4 py-2.5 text-sm font-bold text-white disabled:opacity-40"><Plus size={16}/>ເພີ່ມບັນຊີ</button>
    </header>
    <SettingsTabs active="bank-accounts"/>
    {error && <div role="alert" className="rounded-xl border border-rose-300 p-4 text-sm text-rose-600">{error}<button className="ml-3 underline" onClick={() => void load()}>ລອງໃໝ່</button></div>}

    {draft && <section aria-label={draft.id ? "ແກ້ໄຂບັນຊີ" : "ເພີ່ມບັນຊີ"} className="rounded-2xl border border-[var(--theme-border)] bg-[var(--theme-surface)] p-5">
      <h2 className="mb-4 font-bold">{draft.id ? "ແກ້ໄຂບັນຊີ" : "ເພີ່ມບັນຊີ"}</h2>
      <fieldset disabled={saving} className="grid gap-4 sm:grid-cols-2">
        <div className="text-sm font-bold sm:col-span-2">ປະເພດ
          <div className="mt-1 flex gap-2">
            {(["bank", "cash"] as const).map((kind) => (
              <button key={kind} type="button" aria-pressed={draft.kind === kind} onClick={() => patch({ kind })}
                className={`inline-flex items-center gap-2 rounded-xl border px-4 py-2 text-sm ${draft.kind === kind ? "bg-blue-600 font-bold text-white" : ""}`}>
                {kind === "bank" ? <Landmark size={16}/> : <Banknote size={16}/>}{KIND_LABELS[kind]}
              </button>
            ))}
          </div>
        </div>
        <label className="text-sm font-bold">ຊື່ບັນຊີ (ທີ່ສະແດງໃນລະບົບ)<input maxLength={80} value={draft.name} onChange={(event) => patch({ name: event.target.value })} className={control} placeholder={draft.kind === "bank" ? "BCEL ຮ້ານ" : "ເງິນສົດໜ້າຮ້ານ"}/></label>
        {draft.kind === "bank" && <>
          <label className="text-sm font-bold">ທະນາຄານ<input maxLength={80} value={draft.bank_name ?? ""} onChange={(event) => patch({ bank_name: event.target.value })} className={control} placeholder="BCEL, LDB, JDB…"/></label>
          <label className="text-sm font-bold">ເລກບັນຊີ<input maxLength={60} inputMode="numeric" value={draft.account_number ?? ""} onChange={(event) => patch({ account_number: event.target.value })} className={control}/></label>
          <label className="text-sm font-bold">ຊື່ເຈົ້າຂອງບັນຊີ<input maxLength={120} value={draft.account_holder ?? ""} onChange={(event) => patch({ account_holder: event.target.value })} className={control}/></label>
        </>}
        <label className="text-sm font-bold">ລຳດັບ<input type="number" step="1" value={draft.sort_order} onChange={(event) => patch({ sort_order: Number(event.target.value) })} className={control}/></label>
        <label className="text-sm font-bold sm:col-span-2">ໝາຍເຫດ<input maxLength={500} value={draft.note ?? ""} onChange={(event) => patch({ note: event.target.value })} className={control}/></label>
        <label className="flex items-center gap-2 text-sm font-bold"><input type="checkbox" checked={draft.is_active} onChange={(event) => patch({ is_active: event.target.checked })}/>ເປີດໃຊ້ງານ</label>
      </fieldset>
      <footer className="mt-5 flex flex-wrap justify-end gap-2">
        <button disabled={saving} onClick={() => { markClean(); setDraft(null); }} className="inline-flex items-center gap-2 rounded-xl border px-4 py-2 text-sm"><X size={16}/>ຍົກເລີກ</button>
        <button disabled={saving} onClick={() => void save()} className="inline-flex items-center gap-2 rounded-xl bg-blue-600 px-4 py-2 text-sm font-bold text-white disabled:opacity-40"><Save size={16}/>{saving ? "ກຳລັງບັນທຶກ…" : "ບັນທຶກ"}</button>
      </footer>
    </section>}

    {loading ? <p role="status">ກຳລັງໂຫຼດ…</p> : !error && <div className="space-y-3">
      {rows.map((row) => (
        <article key={row.id} className={`flex flex-wrap items-center justify-between gap-4 rounded-xl border border-[var(--theme-border)] bg-[var(--theme-surface)] p-4 ${row.is_active ? "" : "opacity-60"}`}>
          <div className="flex items-start gap-3">
            <span className={`mt-0.5 rounded-lg p-2 ${row.kind === "cash" ? "bg-amber-50 text-amber-800" : "bg-sky-50 text-sky-800"}`}>{row.kind === "cash" ? <Banknote size={18}/> : <Landmark size={18}/>}</span>
            <div>
              <h2 className="font-bold">{row.name}</h2>
              <p className="mt-1 text-xs text-[var(--theme-muted)]">
                {KIND_LABELS[row.kind]}
                {row.kind === "bank" && [row.bank_name, row.account_number, row.account_holder].filter(Boolean).map((part) => ` · ${part}`).join("")}
                {` · ລຳດັບ ${row.sort_order} · ${row.is_active ? "ເປີດໃຊ້ງານ" : "ປິດໃຊ້ງານ"}`}
              </p>
              {row.note && <p className="mt-1 text-xs text-[var(--theme-muted)]">{row.note}</p>}
            </div>
          </div>
          <button disabled={saving || !!draft} aria-label={`ແກ້ໄຂ ${row.name}`} onClick={() => setDraft({ ...row })} className="inline-flex items-center gap-2 rounded-xl border px-3 py-2 text-sm disabled:opacity-40"><Pencil size={16}/>ແກ້ໄຂ</button>
        </article>
      ))}
      {!rows.length && <p className="rounded-xl border border-dashed p-8 text-center">ຍັງບໍ່ມີບັນຊີ</p>}
    </div>}
  </div>;
}
