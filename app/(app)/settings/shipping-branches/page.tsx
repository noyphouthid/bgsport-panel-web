"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { FileSpreadsheet, Pencil, Plus, Save, Truck, X } from "lucide-react";
import toast from "react-hot-toast";
import { SettingsTabs } from "../_components/settings-tabs";
import { BranchImport } from "./_components/branch-import";
import { CarrierManager } from "./_components/carrier-manager";
import { authenticatedFetch } from "@/lib/authenticated-fetch";
import type { BranchInput, ManagedBranch } from "@/lib/branch-settings";
import { LAOS_DISTRICTS } from "@/lib/laos-districts";
import { LAOS_PROVINCES } from "@/lib/laos-provinces";
import { parseLaosVillages, type LaosVillage } from "@/lib/laos-villages";
import { useCarriers } from "@/lib/use-carriers";
import { useUnsavedChangesGuard } from "@/lib/use-unsaved-changes-guard";

const control = "mt-1 w-full rounded-xl border border-[var(--theme-border)] bg-[var(--theme-surface)] px-3 py-2.5 text-sm disabled:opacity-50";
const PAGE = 50;
const VIEWS = { all: "ທັງໝົດ", custom: "ຮ້ານເພີ່ມເອງ", unknown: "ຍັງບໍ່ຮູ້ບ້ານ", hidden: "ປິດໃຊ້ງານ" } as const;
type View = keyof typeof VIEWS;
type Draft = BranchInput & { id?: string; provinceId: string; imported: boolean };
const provinceOf = (districtCode: string | null) => LAOS_DISTRICTS.find((item) => item.code === districtCode)?.provinceId ?? "";

async function readJson<T>(response: Response): Promise<T> {
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error((body as { error?: string }).error || "ເກີດຂໍ້ຜິດພາດ");
  return body as T;
}

export default function ShippingBranchesSettingsPage() {
  const [rows, setRows] = useState<ManagedBranch[]>([]);
  const [villages, setVillages] = useState<Map<string, LaosVillage[]>>(new Map());
  const { carriers, ready: carriersReady, error: carriersError, reload: reloadCarriers } = useCarriers();
  const carrierNames = useMemo(() => new Map(carriers.map((item) => [item.id, item.name])), [carriers]);
  const [panel, setPanel] = useState<"carriers" | "import" | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [provider, setProvider] = useState("");
  const [view, setView] = useState<View>("all");
  const [province, setProvince] = useState("");
  const [query, setQuery] = useState("");
  const [limit, setLimit] = useState(PAGE);
  const pageRef = useRef<HTMLDivElement | null>(null);
  const formRef = useRef<HTMLElement | null>(null);
  const { markClean } = useUnsavedChangesGuard({ scopeRef: formRef, enabled: !!draft });

  const load = useCallback(async () => {
    setLoading(true); setError("");
    try {
      const [data, villageData] = await Promise.all([
        authenticatedFetch("/api/shipping-branches").then((response) => readJson<{ branches: ManagedBranch[] }>(response)),
        import("@/lib/data/laos-villages.json"),
      ]);
      setRows(data.branches); setVillages(parseLaosVillages(villageData.default));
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

  const visible = useMemo(() => {
    const needle = query.trim().normalize("NFC").toLowerCase();
    return rows.filter((row) => (!provider || row.provider === provider)
      && (view === "hidden" ? !row.isActive : row.isActive)
      && (view !== "custom" || row.isCustom)
      && (view !== "unknown" || !row.villageCode)
      && (!province || provinceOf(row.districtCode) === province)
      && (!needle || `${row.name} ${row.code} ${row.village} ${row.place}`.normalize("NFC").toLowerCase().includes(needle)))
      .sort((a, b) => Number(b.isCustom) - Number(a.isCustom) || (a.districtCode ?? "").localeCompare(b.districtCode ?? "") || a.name.localeCompare(b.name, "lo"));
  }, [rows, provider, view, province, query]);
  const show = (update: () => void) => { update(); setLimit(PAGE); };
  const patch = (fields: Partial<Draft>) => setDraft((current) => (current ? { ...current, ...fields } : null));
  const openDraft = (next: Draft) => { setPanel(null); setDraft(next); requestAnimationFrame(() => pageRef.current?.scrollIntoView({ block: "start" })); };
  const districtVillages = useMemo(() => [...(villages.get(draft?.districtCode ?? "") ?? [])].sort((a, b) => a.name.localeCompare(b.name, "lo")), [villages, draft?.districtCode]);

  async function save() {
    if (!draft || saving) return;
    if (!draft.provider) return void toast.error("ກະລຸນາເລືອກຂົນສົ່ງ");
    if (!draft.name.trim()) return void toast.error("ກະລຸນາປ້ອນຊື່ສາຂາ");
    if (!draft.districtCode && !draft.imported) return void toast.error("ກະລຸນາເລືອກແຂວງ ແລະ ເມືອງ");
    setSaving(true);
    try {
      const { id, name, code, districtCode, villageCode, isActive } = draft;
      const { branch } = await readJson<{ branch: ManagedBranch }>(await authenticatedFetch("/api/shipping-branches", {
        method: id ? "PATCH" : "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id, provider: draft.provider, name, code, districtCode, villageCode, isActive }),
      }));
      setRows((current) => [...current.filter((row) => row.id !== branch.id), branch]);
      markClean(); setDraft(null); toast.success("ບັນທຶກສາຂາແລ້ວ");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "ບັນທຶກບໍ່ສຳເລັດ");
    } finally {
      setSaving(false);
    }
  }

  return <div ref={pageRef} className="space-y-5 text-[var(--theme-foreground)]">
    <header className="flex flex-wrap items-start justify-between gap-4">
      <div>
        <h1 className="flex items-center gap-2 text-2xl font-bold"><Truck size={24}/>ຈັດການຂໍ້ມູນການຈັດສົ່ງ</h1>
        <p className="mt-2 text-sm text-[var(--theme-muted)]">ສາຂາຂົນສົ່ງທີ່ເລືອກໄດ້ໃນໜ້າຈັດສົ່ງ ແລະໃບຝາກເຄື່ອງ. ເພີ່ມສາຂາທີ່ຍັງບໍ່ມີ ຫຼືລະບຸບ້ານໃຫ້ສາຂາເກົ່າ</p>
      </div>
      <div className="flex flex-wrap gap-2">
      <button type="button" disabled={!!draft} aria-expanded={panel === "carriers"} onClick={() => setPanel(panel === "carriers" ? null : "carriers")} className="inline-flex items-center gap-2 rounded-xl border px-4 py-2.5 text-sm font-bold disabled:opacity-40"><Truck size={16}/>ຈັດການຂົນສົ່ງ</button>
      <button type="button" disabled={!!draft} aria-expanded={panel === "import"} onClick={() => setPanel(panel === "import" ? null : "import")} className="inline-flex items-center gap-2 rounded-xl border px-4 py-2.5 text-sm font-bold disabled:opacity-40"><FileSpreadsheet size={16}/>ນຳເຂົ້າ Excel</button>
      <button disabled={loading || !!error || saving || !!draft} onClick={() => openDraft({ provider, name: "", code: "", provinceId: "", districtCode: "", villageCode: "", isActive: true, imported: false })} className="inline-flex items-center gap-2 rounded-xl bg-blue-600 px-4 py-2.5 text-sm font-bold text-white disabled:opacity-40"><Plus size={16}/>ເພີ່ມສາຂາ</button>
      </div>
    </header>
    <SettingsTabs active="shipping-branches"/>
    {error && <div role="alert" className="rounded-xl border border-rose-300 p-4 text-sm text-rose-600">{error}<button className="ml-3 underline" onClick={() => void load()}>ລອງໃໝ່</button></div>}
    {carriersError && <div role="alert" className="rounded-xl border border-rose-300 p-4 text-sm text-rose-600">{carriersError}<button className="ml-3 underline" onClick={() => void reloadCarriers()}>ລອງໃໝ່</button></div>}
    {panel === "carriers" && <CarrierManager carriers={carriers} ready={carriersReady} onChanged={reloadCarriers} onClose={() => setPanel(null)}/>}
    {panel === "import" && <BranchImport carriers={carriers.filter((item) => item.isActive)} onImported={load} onClose={() => setPanel(null)}/>}

    {draft && <section ref={formRef} aria-label={draft.id ? "ແກ້ໄຂສາຂາ" : "ເພີ່ມສາຂາ"} className="rounded-2xl border border-[var(--theme-border)] bg-[var(--theme-surface)] p-5">
      <h2 className="font-bold">{draft.id ? "ແກ້ໄຂສາຂາ" : "ເພີ່ມສາຂາ"}</h2>
      {draft.imported && <p className="mt-1 text-xs text-[var(--theme-muted)]">ສາຂານີ້ນຳເຂົ້າຈາກຂົນສົ່ງ ຈຶ່ງແກ້ໄດ້ສະເພາະບ້ານ ແລະການເປີດໃຊ້ງານ</p>}
      <fieldset disabled={saving} className="mt-4 grid gap-4 sm:grid-cols-3">
        <div><label htmlFor="branch-provider" className="text-sm font-bold">ຂົນສົ່ງ</label>
          <select id="branch-provider" disabled={draft.imported} value={draft.provider} onChange={(event) => patch({ provider: event.target.value, ...(event.target.value === "bus" ? { code: "" } : {}) })} className={control}>
            <option value="">ເລືອກຂົນສົ່ງ</option>
            {carriers.filter((item) => item.isActive || item.id === draft.provider).map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
          </select></div>
        <div><label htmlFor="branch-name" className="text-sm font-bold">ຊື່ສາຂາ</label>
          <input id="branch-name" maxLength={120} disabled={draft.imported} value={draft.name} onChange={(event) => patch({ name: event.target.value })} placeholder={draft.provider === "bus" ? "ສະຖານີລົດ / ຈຸດຝາກລົງ" : ""} className={control}/></div>
        <div><label htmlFor="branch-code" className="text-sm font-bold">ລະຫັດສາຂາ (ຖ້າມີ)</label>
          <input id="branch-code" maxLength={40} disabled={draft.imported || draft.provider === "bus"} value={draft.code} onChange={(event) => patch({ code: event.target.value })} className={control}/></div>
        <div><label htmlFor="branch-province" className="text-sm font-bold">ແຂວງ</label>
          <select id="branch-province" disabled={draft.imported} value={draft.provinceId} onChange={(event) => patch({ provinceId: event.target.value, districtCode: "", villageCode: "" })} className={control}>
            <option value="">ເລືອກແຂວງ</option>
            {LAOS_PROVINCES.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
          </select></div>
        <div><label htmlFor="branch-district" className="text-sm font-bold">ເມືອງ</label>
          <select id="branch-district" disabled={draft.imported || !draft.provinceId} value={draft.districtCode} onChange={(event) => patch({ districtCode: event.target.value, villageCode: "" })} className={control}>
            <option value="">{draft.provinceId ? "ເລືອກເມືອງ" : "ເລືອກແຂວງກ່ອນ"}</option>
            {LAOS_DISTRICTS.filter((item) => item.provinceId === draft.provinceId).map((item) => <option key={item.code} value={item.code}>{item.name}</option>)}
          </select></div>
        <div><label htmlFor="branch-village" className="text-sm font-bold">ບ້ານ</label>
          <select id="branch-village" disabled={!districtVillages.length} value={draft.villageCode} onChange={(event) => patch({ villageCode: event.target.value })} className={control}>
            <option value="">{!draft.districtCode ? "ເລືອກເມືອງກ່ອນ" : draft.imported ? "ໃຫ້ລະບົບຈັບຄູ່ເອງ" : "ບໍ່ລະບຸບ້ານ"}</option>
            {districtVillages.map((item) => <option key={item.code} value={item.code}>{item.name}</option>)}
          </select></div>
        <label className="flex items-center gap-2 text-sm font-bold sm:col-span-3"><input type="checkbox" checked={draft.isActive} onChange={(event) => patch({ isActive: event.target.checked })}/>ເປີດໃຊ້ງານ (ສະແດງໃນໜ້າຈັດສົ່ງ)</label>
      </fieldset>
      <footer className="mt-5 flex flex-wrap justify-end gap-2">
        <button disabled={saving} onClick={() => { markClean(); setDraft(null); }} className="inline-flex items-center gap-2 rounded-xl border px-4 py-2 text-sm"><X size={16}/>ຍົກເລີກ</button>
        <button disabled={saving} onClick={() => void save()} className="inline-flex items-center gap-2 rounded-xl bg-blue-600 px-4 py-2 text-sm font-bold text-white disabled:opacity-40"><Save size={16}/>{saving ? "ກຳລັງບັນທຶກ…" : "ບັນທຶກ"}</button>
      </footer>
    </section>}

    {loading ? <p role="status">ກຳລັງໂຫຼດ…</p> : !error && <>
      <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
        <select aria-label="ກອງຂົນສົ່ງ" value={provider} onChange={(event) => show(() => setProvider(event.target.value))} className={control}>
          <option value="">ທຸກຂົນສົ່ງ</option>
          {carriers.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
        </select>
        <select aria-label="ກອງສະຖານະ" value={view} onChange={(event) => show(() => setView(event.target.value as View))} className={control}>
          {(Object.keys(VIEWS) as View[]).map((key) => <option key={key} value={key}>{VIEWS[key]}</option>)}
        </select>
        <select aria-label="ກອງແຂວງ" value={province} onChange={(event) => show(() => setProvince(event.target.value))} className={control}>
          <option value="">ທຸກແຂວງ</option>
          {LAOS_PROVINCES.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
        </select>
        <input type="search" aria-label="ຄົ້ນຫາສາຂາ" value={query} onChange={(event) => show(() => setQuery(event.target.value))} placeholder="ຄົ້ນຫາຊື່, ລະຫັດ, ບ້ານ" className={control}/>
      </div>
      <p className="text-sm text-[var(--theme-muted)]">{visible.length.toLocaleString()} ສາຂາ</p>
      <div className="space-y-2">
        {visible.slice(0, limit).map((row) => <article key={row.id} aria-label={row.name} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--theme-border)] bg-[var(--theme-surface)] p-4">
          <div className="min-w-0 flex-1">
            <h2 className="break-words font-bold">{row.name}{row.code && <span className="ml-2 text-xs font-normal text-[var(--theme-muted)]">{row.code}</span>}</h2>
            <p className="mt-1 text-xs text-[var(--theme-muted)]">{carrierNames.get(row.provider) ?? row.provider} · {row.place || "-"} · {row.village ? `ບ້ານ ${row.village}${row.villageChosen ? "" : " (ລະບົບຈັບຄູ່)"}` : <span className="font-bold text-amber-700">ຍັງບໍ່ຮູ້ບ້ານ</span>}{row.isCustom && <span className="ml-2 rounded-full bg-sky-50 px-2 py-0.5 font-bold text-sky-800">ຮ້ານເພີ່ມເອງ</span>}</p>
          </div>
          <button disabled={saving || !!draft} aria-label={`ແກ້ໄຂ ${row.name}`} onClick={() => openDraft({ id: row.id, provider: row.provider, name: row.name, code: row.code, provinceId: provinceOf(row.districtCode), districtCode: row.districtCode ?? "", villageCode: row.villageChosen ? row.villageCode ?? "" : "", isActive: row.isActive, imported: !row.isCustom })} className="inline-flex items-center gap-2 rounded-xl border px-3 py-2 text-sm disabled:opacity-40"><Pencil size={16}/>ແກ້ໄຂ</button>
        </article>)}
        {!visible.length && <p className="rounded-xl border border-dashed p-8 text-center">ບໍ່ມີສາຂາ</p>}
      </div>
      {visible.length > limit && <button type="button" onClick={() => setLimit(limit + PAGE)} className="w-full rounded-xl border px-4 py-2.5 text-sm font-bold">ສະແດງເພີ່ມ ({(visible.length - limit).toLocaleString()})</button>}
    </>}
  </div>;
}
