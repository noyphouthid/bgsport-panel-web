"use client";
import { useCallback, useEffect, useMemo, useState } from "react";
import { ArrowRight, Check, ChevronDown, ChevronRight, MapPinned, RotateCcw } from "lucide-react";
import toast from "react-hot-toast";
import { SettingsTabs } from "../_components/settings-tabs";
import { authenticatedFetch } from "@/lib/authenticated-fetch";
import { LAOS_DISTRICTS } from "@/lib/laos-districts";
import { LAOS_PROVINCES } from "@/lib/laos-provinces";
import { billKey, correctionCodes, describeDistrict, groupLocationBills, type LocationBill, type LocationCorrection, type LocationCorrectionInput, type LocationGroup, type LocationStatus } from "@/lib/delivery-locations";

const control = "rounded-xl border border-[var(--theme-border)] bg-[var(--theme-surface)] px-3 py-2 text-sm disabled:opacity-50";
const PAGE = 50;
type Filter = LocationStatus | "all";
const STATUS: Record<LocationStatus, { label: string; badge: string; help: string }> = {
  unresolved: { label: "ເຊື່ອມບໍ່ໄດ້", badge: "bg-rose-50 text-rose-700", help: "ລະບົບບໍ່ຮູ້ວ່າແມ່ນເມືອງໃດ ກະລຸນາເລືອກເອງ" },
  conflict: { label: "ຂັດກັບສາຂາ", badge: "bg-amber-50 text-amber-800", help: "ເມືອງໃນບິນ ບໍ່ຕົງກັບເມືອງຂອງສາຂາຂົນສົ່ງ" },
  adjusted: { label: "ລະບົບແປງໃຫ້", badge: "bg-sky-50 text-sky-800", help: "ສະກົດບໍ່ຕົງຊື່ທາງການ ລະບົບແປງໃຫ້ແລ້ວ ກະລຸນາກວດວ່າຖືກ" },
  exact: { label: "ຕົງຊື່ທາງການ", badge: "bg-slate-100 text-slate-700", help: "ຂໍ້ຄວາມໃນບິນຕົງກັບຊື່ທາງການ" },
  reviewed: { label: "ກວດແລ້ວ", badge: "bg-emerald-50 text-emerald-700", help: "ທ່ານຢືນຢັນ ຫຼືແກ້ໄຂແລ້ວ" },
};
const STATUS_ORDER = Object.keys(STATUS) as LocationStatus[];

async function readJson<T>(response: Response): Promise<T> {
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error((body as { error?: string }).error || "ເກີດຂໍ້ຜິດພາດ");
  return body as T;
}
const place = (code: string | null) => {
  const found = describeDistrict(code);
  return found ? `${found.district} · ${found.province}` : "ຍັງບໍ່ຮູ້ເມືອງ";
};
const formatDate = (value: string | null) => (value ? new Date(value).toLocaleDateString("en-GB") : "-");

function DistrictSelect({ code, onChange, disabled, label }: { code: string | null; onChange: (code: string | null) => void; disabled: boolean; label: string }) {
  const [province, setProvince] = useState<string>(describeDistrict(code)?.provinceId ?? "");
  // A chosen district decides the province; without one, keep the province being browsed.
  const provinceId = describeDistrict(code)?.provinceId ?? province;
  return <div className="flex flex-wrap gap-2">
    <select aria-label={`ແຂວງ: ${label}`} disabled={disabled} value={provinceId} onChange={(event) => { setProvince(event.target.value); onChange(null); }} className={control}>
      <option value="">ເລືອກແຂວງ</option>
      {LAOS_PROVINCES.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
    </select>
    <select aria-label={`ເມືອງ: ${label}`} disabled={disabled || !provinceId} value={code ?? ""} onChange={(event) => { setProvince(provinceId); onChange(event.target.value || null); }} className={control}>
      <option value="">{provinceId ? "ເລືອກເມືອງ" : "ເລືອກແຂວງກ່ອນ"}</option>
      {LAOS_DISTRICTS.filter((item) => item.provinceId === provinceId).map((item) => <option key={item.code} value={item.code}>{item.name}</option>)}
    </select>
  </div>;
}

export default function DeliveryLocationsSettingsPage() {
  const [bills, setBills] = useState<LocationBill[]>([]);
  const [corrections, setCorrections] = useState<LocationCorrection[]>([]);
  const [missing, setMissing] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [filter, setFilter] = useState<Filter>("unresolved");
  const [province, setProvince] = useState("");
  const [query, setQuery] = useState("");
  const [limit, setLimit] = useState(PAGE);
  // Unsaved choices by group/bill key; null means the user cleared the district.
  const [drafts, setDrafts] = useState<Record<string, string | null>>({});
  const [open, setOpen] = useState<Record<string, boolean>>({});
  const [selected, setSelected] = useState<Set<string>>(new Set());

  const load = useCallback(async () => {
    setLoading(true); setError("");
    try {
      const data = await readJson<{ ready: boolean; migration: string; corrections: LocationCorrection[]; bills: LocationBill[] }>(await authenticatedFetch("/api/delivery-locations?view=review"));
      setBills(data.bills); setCorrections(data.corrections); setMissing(data.ready ? "" : data.migration);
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

  const codes = useMemo(() => correctionCodes(corrections), [corrections]);
  const info = useMemo(() => new Map(corrections.map((row) => [row.match_key, row])), [corrections]);
  const groups = useMemo(() => groupLocationBills(bills, codes), [bills, codes]);
  const counts = useMemo(() => {
    const result = Object.fromEntries(STATUS_ORDER.map((status) => [status, { groups: 0, bills: 0 }])) as Record<LocationStatus, { groups: number; bills: number }>;
    for (const group of groups) { result[group.status].groups += 1; result[group.status].bills += group.bills.length; }
    return result;
  }, [groups]);
  const linked = useMemo(() => groups.reduce((sum, group) => sum + (group.code ? group.bills.length : group.bills.filter((bill) => codes.has(billKey(bill.id))).length), 0), [groups, codes]);

  const visible = useMemo(() => {
    const needle = query.trim().normalize("NFC").toLowerCase();
    return groups
      .filter((group) => (filter === "all" || group.status === filter)
        && (!province || describeDistrict(group.code)?.provinceId === province)
        && (!needle || [group.province, group.district, place(group.code), ...group.bills.flatMap((bill) => [bill.requestNo, bill.orderCode, bill.branch])].some((text) => text.normalize("NFC").toLowerCase().includes(needle))))
      // Spellings of one district sit together, so a wrong one stands out.
      .sort((a, b) => (a.code ?? "").localeCompare(b.code ?? "") || b.bills.length - a.bills.length || a.key.localeCompare(b.key));
  }, [groups, filter, province, query]);
  const shown = visible.slice(0, limit);
  const locked = saving || !!missing;
  const draftOf = (key: string, current: string | null) => (key in drafts ? drafts[key] : current);
  const confirmable = (group: LocationGroup) => group.canCorrectByText && group.status !== "reviewed" && !!draftOf(group.key, group.code);
  const chosen = shown.filter((group) => selected.has(group.key) && confirmable(group));

  function changeView(update: () => void) { update(); setLimit(PAGE); setSelected(new Set()); }

  async function save(items: LocationCorrectionInput[], keys: string[]) {
    if (!items.length || saving) return;
    setSaving(true);
    try {
      const { corrections: saved } = await readJson<{ corrections: LocationCorrection[] }>(await authenticatedFetch("/api/delivery-locations", {
        method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ items }),
      }));
      const savedKeys = new Set(saved.map((row) => row.match_key));
      setCorrections((current) => [...current.filter((row) => !savedKeys.has(row.match_key)), ...saved]);
      clearDrafts(keys);
      setSelected(new Set());
      toast.success(`ບັນທຶກແລ້ວ ${saved.length.toLocaleString()} ລາຍການ`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "ບັນທຶກບໍ່ສຳເລັດ");
    } finally {
      setSaving(false);
    }
  }
  async function undo(key: string) {
    if (saving) return;
    setSaving(true);
    try {
      await readJson(await authenticatedFetch("/api/delivery-locations", { method: "DELETE", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ key }) }));
      setCorrections((current) => current.filter((row) => row.match_key !== key));
      clearDrafts([key]);
      toast.success("ຍົກເລີກການແກ້ໄຂແລ້ວ");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "ຍົກເລີກບໍ່ສຳເລັດ");
    } finally {
      setSaving(false);
    }
  }
  const clearDrafts = (keys: string[]) => setDrafts((current) => Object.fromEntries(Object.entries(current).filter(([key]) => !keys.includes(key))));
  const setDraft = (key: string, code: string | null) => setDrafts((current) => ({ ...current, [key]: code }));
  const textItem = (group: LocationGroup): LocationCorrectionInput => ({ kind: "text", province: group.province, district: group.district, code: draftOf(group.key, group.code)! });

  return <div className="space-y-5 text-[var(--theme-foreground)]">
    <header>
      <h1 className="flex items-center gap-2 text-2xl font-bold"><MapPinned size={24}/>ກວດເມືອງ-ແຂວງຈັດສົ່ງ</h1>
      <p className="mt-2 text-sm text-[var(--theme-muted)]">ກວດວ່າຂໍ້ຄວາມໃນບິນ ເຊື່ອມກັບເມືອງທາງການຖືກບໍ່. ການແກ້ໄຂມີຜົນໃນລາຍງານຈັດສົ່ງລູກຄ້າ ແລະບໍ່ປ່ຽນຂໍ້ຄວາມໃນບິນເດີມ</p>
    </header>
    <SettingsTabs active="delivery-locations"/>
    {error && <div role="alert" className="rounded-xl border border-rose-300 p-4 text-sm text-rose-600">{error}<button className="ml-3 underline" onClick={() => void load()}>ລອງໃໝ່</button></div>}
    {missing && <div role="alert" className="rounded-xl bg-amber-50 p-4 text-sm text-amber-800">ເບິ່ງໄດ້ຢ່າງດຽວ: ກະລຸນາອັບເດດຖານຂໍ້ມູນກ່ອນ ຈຶ່ງບັນທຶກການແກ້ໄຂໄດ້ ({missing})</div>}

    {loading ? <p role="status">ກຳລັງໂຫຼດ…</p> : !error && <>
      <p className="text-sm">ເຊື່ອມກັບເມືອງທາງການແລ້ວ <b>{linked.toLocaleString()}</b> / {bills.length.toLocaleString()} ໃບ</p>
      <div role="group" aria-label="ສະຖານະ" className="flex flex-wrap gap-2">
        {([...STATUS_ORDER, "all"] as Filter[]).map((value) => <button key={value} type="button" aria-pressed={filter === value} onClick={() => changeView(() => setFilter(value))}
          className={`rounded-xl border px-4 py-2 text-left text-sm ${filter === value ? "border-sky-600 bg-sky-600 text-white" : "border-[var(--theme-border)] bg-[var(--theme-surface)]"}`}>
          <span className="block font-bold">{value === "all" ? "ທັງໝົດ" : STATUS[value].label}</span>
          <span className="text-xs">{value === "all" ? `${groups.length} ແບບ · ${bills.length} ໃບ` : `${counts[value].groups} ແບບ · ${counts[value].bills} ໃບ`}</span>
        </button>)}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <input type="search" aria-label="ຄົ້ນຫາ" value={query} onChange={(event) => changeView(() => setQuery(event.target.value))} placeholder="ຄົ້ນຫາເມືອງ, ອໍເດີ, ສາຂາ" className={`${control} min-w-64 flex-1`}/>
        <select aria-label="ກອງຕາມແຂວງ" value={province} onChange={(event) => changeView(() => setProvince(event.target.value))} className={control}>
          <option value="">ທຸກແຂວງ</option>
          {LAOS_PROVINCES.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
        </select>
      </div>
      {filter !== "all" && <p className="text-xs text-[var(--theme-muted)]">{STATUS[filter].help}</p>}
      {shown.some(confirmable) && <div className="flex flex-wrap items-center gap-3 text-sm">
        <label className="flex items-center gap-2"><input type="checkbox" disabled={locked} checked={shown.filter(confirmable).every((group) => selected.has(group.key))} onChange={(event) => setSelected(event.target.checked ? new Set(shown.filter(confirmable).map((group) => group.key)) : new Set())}/>ເລືອກທັງໝົດທີ່ສະແດງ</label>
        <button disabled={locked || !chosen.length} onClick={() => void save(chosen.map(textItem), chosen.map((group) => group.key))} className="inline-flex items-center gap-2 rounded-xl bg-blue-600 px-4 py-2 font-bold text-white disabled:opacity-40"><Check size={16}/>ຢືນຢັນທີ່ເລືອກ ({chosen.length})</button>
      </div>}

      <div className="space-y-3">
        {shown.map((group) => {
          const name = [group.district, group.province].filter(Boolean).join(" / ") || "(ວ່າງ)";
          const code = draftOf(group.key, group.code);
          const correction = info.get(group.key);
          const expanded = open[group.key] ?? (!group.canCorrectByText || group.status === "conflict");
          return <article key={group.key} aria-label={name} className="rounded-xl border border-[var(--theme-border)] bg-[var(--theme-surface)] p-4">
            <div className="flex flex-wrap items-center gap-3">
              {confirmable(group) && <input type="checkbox" aria-label={`ເລືອກ ${name}`} disabled={locked} checked={selected.has(group.key)} onChange={(event) => setSelected((current) => { const next = new Set(current); if (event.target.checked) next.add(group.key); else next.delete(group.key); return next; })}/>}
              <div className="min-w-48 flex-1">
                <p className="flex flex-wrap items-center gap-2 font-bold">{name}<ArrowRight size={16} aria-hidden/><span className={group.code ? "" : "text-rose-600"}>{place(group.code)}</span></p>
                <p className="mt-1 flex flex-wrap items-center gap-2 text-xs text-[var(--theme-muted)]">
                  <span className={`rounded-full px-2 py-0.5 font-bold ${STATUS[group.status].badge}`}>{STATUS[group.status].label}</span>
                  {correction && <span>{correction.updated_by_name || "-"} · {formatDate(correction.updated_at)}</span>}
                  {group.suggestedCode && group.suggestedCode !== group.code && <span className="text-amber-700">ສາຂາຂົນສົ່ງຢູ່: {place(group.suggestedCode)}
                    {group.canCorrectByText && <button type="button" disabled={locked} onClick={() => setDraft(group.key, group.suggestedCode)} className="ml-2 underline">ໃຊ້ເມືອງນີ້</button>}</span>}
                </p>
              </div>
              {group.canCorrectByText && <>
                <DistrictSelect code={code} disabled={locked} label={name} onChange={(next) => setDraft(group.key, next)}/>
                <button disabled={locked || !code || (!!group.textCode && code === group.textCode)} onClick={() => void save([textItem(group)], [group.key])} className="inline-flex items-center gap-2 rounded-xl bg-blue-600 px-4 py-2 text-sm font-bold text-white disabled:opacity-40"><Check size={16}/>{code && code === group.autoCode ? "ຢືນຢັນວ່າຖືກ" : "ບັນທຶກທັງກຸ່ມ"}</button>
                {correction && <button disabled={locked} onClick={() => void undo(group.key)} className="inline-flex items-center gap-2 rounded-xl border px-3 py-2 text-sm disabled:opacity-40"><RotateCcw size={16}/>ຍົກເລີກ</button>}
              </>}
            </div>
            <button type="button" aria-expanded={expanded} onClick={() => setOpen((current) => ({ ...current, [group.key]: !expanded }))} className="mt-3 inline-flex items-center gap-1 text-sm font-bold text-sky-700">{expanded ? <ChevronDown size={16}/> : <ChevronRight size={16}/>}{group.bills.length.toLocaleString()} ໃບ · ແກ້ເທື່ອລະບິນ</button>
            {expanded && <ul className="mt-2 divide-y divide-[var(--theme-border)] border-t border-[var(--theme-border)]">
              {group.bills.map((bill) => {
                const key = billKey(bill.id);
                const saved = codes.get(key) ?? null;
                const billCode = draftOf(key, saved);
                return <li key={bill.id} aria-label={bill.requestNo} className="flex flex-wrap items-center gap-3 py-3 text-sm">
                  <div className="min-w-48 flex-1">
                    <p><b>{bill.orderCode}</b> · {bill.requestNo} · {formatDate(bill.scheduledAt)}</p>
                    <p className="text-xs text-[var(--theme-muted)]">{bill.carriers.join(", ") || "-"} · {bill.branch || "ບໍ່ມີຊື່ສາຂາ"}</p>
                    {saved && <p className="text-xs font-bold text-emerald-700">ແກ້ສະເພາະໃບນີ້: {place(saved)}</p>}
                    {bill.branchCode && bill.branchCode !== (saved ?? group.code) && <p className="text-xs text-amber-700">ສາຂາຂົນສົ່ງຢູ່: {place(bill.branchCode)} <button type="button" disabled={locked} onClick={() => setDraft(key, bill.branchCode)} className="underline">ໃຊ້ເມືອງນີ້</button></p>}
                  </div>
                  <DistrictSelect code={billCode} disabled={locked} label={bill.requestNo} onChange={(next) => setDraft(key, next)}/>
                  <button disabled={locked || !billCode || billCode === saved} onClick={() => void save([{ kind: "bill", requestId: bill.id, code: billCode! }], [key])} className="rounded-xl border px-3 py-2 font-bold disabled:opacity-40">ບັນທຶກໃບນີ້</button>
                  {saved && <button disabled={locked} aria-label={`ຍົກເລີກ ${bill.requestNo}`} onClick={() => void undo(key)} className="rounded-xl border p-2 disabled:opacity-40"><RotateCcw size={16}/></button>}
                </li>;
              })}
            </ul>}
          </article>;
        })}
        {!shown.length && <p className="rounded-xl border border-dashed p-8 text-center">ບໍ່ມີລາຍການ</p>}
      </div>
      {visible.length > limit && <button type="button" onClick={() => setLimit(limit + PAGE)} className="w-full rounded-xl border px-4 py-2.5 text-sm font-bold">ສະແດງເພີ່ມ ({(visible.length - limit).toLocaleString()})</button>}
    </>}
  </div>;
}
