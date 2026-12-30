"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { Check, Copy, MapPin } from "lucide-react";
import toast from "react-hot-toast";
import { useDirectories } from "../_components/branch-directories";
import { NearbyBranches } from "./_components/nearby-branches";
import { branchCopyText, branchSearchKey, matchesBranchSearch, type DirectoryRow } from "@/lib/branch-directory";
import { LAOS_DISTRICTS } from "@/lib/laos-districts";
import { LAOS_PROVINCES } from "@/lib/laos-provinces";
import { useCarriers } from "@/lib/use-carriers";

const control = "w-full rounded-xl border border-[var(--theme-border)] bg-[var(--theme-surface)] px-3 py-2.5 text-sm disabled:opacity-50";
const COLUMNS = ["ບ້ານ", "ເມືອງ", "ແຂວງ", "ຊື່ສາຂາ", "ຂົນສົ່ງ", "ລະຫັດສາຂາ"];
const PAGE = 50;

export default function ShipmentBranchesPage() {
  const { carriers, loaded: carriersLoaded, error: carriersError, reload } = useCarriers();
  const offered = useMemo(() => (carriersLoaded ? carriers.filter((item) => item.isActive) : []), [carriers, carriersLoaded]);
  const { directories, errors, retry } = useDirectories(offered.map((item) => item.id));
  const [provider, setProvider] = useState("");
  const [provinceId, setProvinceId] = useState("");
  const [district, setDistrict] = useState("");
  const [query, setQuery] = useState("");
  const [limit, setLimit] = useState(PAGE);
  const [copied, setCopied] = useState("");
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);

  const rows = useMemo(
    () => offered.flatMap(({ id: key, name: carrier }) => (directories[key]?.branches ?? []).map((branch) => {
      const row: DirectoryRow = { carrier, branch };
      return { ...row, provider: key, id: `${key}:${branch.id}`, search: branchSearchKey(row) };
    })).sort((a, b) => a.branch.province.localeCompare(b.branch.province, "lo") || a.branch.district.localeCompare(b.branch.district, "lo") || a.branch.name.localeCompare(b.branch.name, "lo")),
    [offered, directories],
  );
  const province = LAOS_PROVINCES.find((item) => item.id === provinceId)?.name ?? "";
  const visible = useMemo(
    () => rows.filter((row) => (!provider || row.provider === provider)
      && (!province || row.branch.province === province)
      && (!district || row.branch.district === district)
      && matchesBranchSearch(row.search, query)),
    [rows, provider, province, district, query],
  );
  const loading = !carriersLoaded || offered.some(({ id: key }) => !directories[key] && !errors[key]);
  const show = (update: () => void) => { update(); setLimit(PAGE); };

  async function copy(row: DirectoryRow & { id: string }) {
    try {
      await navigator.clipboard.writeText(branchCopyText(row));
    } catch {
      toast.error("ຄັດລອກບໍ່ສຳເລັດ ກະລຸນາລອງໃໝ່");
      return;
    }
    toast.success("ຄັດລອກທີ່ຢູ່ສາຂາແລ້ວ");
    setCopied(row.id);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setCopied(""), 2000);
  }

  return <div className="space-y-5 text-[var(--theme-foreground)]">
    <header>
      <h1 className="flex items-center gap-2 text-2xl font-bold"><MapPin size={24}/>ທີ່ຢູ່ສາຂາຂົນສົ່ງ</h1>
      <p className="mt-2 text-sm text-[var(--theme-muted)]">ຄົ້ນຫາສາຂາ ແລ້ວກົດຄັດລອກ ເພື່ອສົ່ງທີ່ຢູ່ໃຫ້ລູກຄ້າ</p>
    </header>

    <NearbyBranches carriers={offered} directories={directories} errors={errors} copied={copied} onCopy={(row) => void copy(row)}/>

    <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4" data-unsaved-ignore="true">
      <input type="search" aria-label="ຄົ້ນຫາສາຂາ" value={query} onChange={(event) => show(() => setQuery(event.target.value))} placeholder="ຄົ້ນຫາບ້ານ, ເມືອງ, ຊື່, ລະຫັດສາຂາ" className={control}/>
      <select aria-label="ກອງຂົນສົ່ງ" value={provider} onChange={(event) => show(() => setProvider(event.target.value))} className={control}>
        <option value="">ທຸກຂົນສົ່ງ</option>
        {offered.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
      </select>
      <select aria-label="ກອງແຂວງ" value={provinceId} onChange={(event) => show(() => { setProvinceId(event.target.value); setDistrict(""); })} className={control}>
        <option value="">ທຸກແຂວງ</option>
        {LAOS_PROVINCES.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
      </select>
      <select aria-label="ກອງເມືອງ" value={district} disabled={!provinceId} onChange={(event) => show(() => setDistrict(event.target.value))} className={control}>
        <option value="">{provinceId ? "ທຸກເມືອງ" : "ເລືອກແຂວງກ່ອນ"}</option>
        {LAOS_DISTRICTS.filter((item) => item.provinceId === provinceId).map((item) => <option key={item.code} value={item.name}>{item.name}</option>)}
      </select>
    </div>

    {carriersError && <div role="alert" className="rounded-xl border border-rose-300 p-3 text-sm text-rose-600">{carriersError}<button type="button" className="ml-3 font-bold underline" onClick={() => void reload()}>ລອງໃໝ່</button></div>}
    {offered.filter((item) => errors[item.id]).map(({ id: key, name }) => <div key={key} role="alert" className="rounded-xl border border-rose-300 p-3 text-sm text-rose-600">{name}: {errors[key]}<button type="button" className="ml-3 font-bold underline" onClick={() => retry(key)}>ລອງໃໝ່</button></div>)}
    <p role="status" className="text-sm text-[var(--theme-muted)]">{visible.length.toLocaleString()} ສາຂາ{loading ? " · ກຳລັງໂຫຼດ…" : ""}</p>

    {visible.length > 0 && <div className="overflow-hidden rounded-xl border border-[var(--theme-border)] bg-[var(--theme-surface)]">
      <table className="block w-full text-left text-sm lg:table">
        <thead className="hidden border-b border-[var(--theme-border)] text-xs text-[var(--theme-muted)] lg:table-header-group">
          <tr>{COLUMNS.map((label) => <th key={label} scope="col" className="px-4 py-3 font-bold">{label}</th>)}<th scope="col" className="px-4 py-3"><span className="sr-only">ຄັດລອກ</span></th></tr>
        </thead>
        <tbody className="block divide-y divide-[var(--theme-border)] lg:table-row-group">
          {visible.slice(0, limit).map((row) => {
            const { branch } = row;
            const cells = [branch.village, branch.district, branch.province, branch.name, row.carrier, branch.code];
            return <tr key={row.id} className="block p-4 lg:table-row lg:p-0">
              {cells.map((value, index) => <td key={COLUMNS[index]} className={`flex gap-3 py-0.5 lg:table-cell lg:px-4 lg:py-3 ${index === 3 ? "font-bold" : ""} ${index === 5 ? "lg:whitespace-nowrap" : ""}`}>
                <span className="w-20 shrink-0 font-normal text-[var(--theme-muted)] lg:hidden">{COLUMNS[index]}</span>
                <span className="min-w-0 break-words">{value || "-"}</span>
              </td>)}
              <td className="block pt-3 lg:table-cell lg:px-4 lg:py-3 lg:text-right">
                <button type="button" aria-label={`ຄັດລອກ ${branch.name}`} onClick={() => void copy(row)} className="inline-flex w-full items-center justify-center gap-2 whitespace-nowrap rounded-xl border border-[var(--theme-border)] px-3 py-2 text-sm font-bold lg:w-auto">
                  {copied === row.id ? <><Check size={16}/>ຄັດລອກແລ້ວ</> : <><Copy size={16}/>ຄັດລອກ</>}
                </button>
              </td>
            </tr>;
          })}
        </tbody>
      </table>
    </div>}
    {!visible.length && !loading && <p className="rounded-xl border border-dashed border-[var(--theme-border)] p-8 text-center text-sm">ບໍ່ພົບສາຂາ</p>}
    {visible.length > limit && <button type="button" onClick={() => setLimit(limit + PAGE)} className="w-full rounded-xl border border-[var(--theme-border)] px-4 py-2.5 text-sm font-bold">ສະແດງເພີ່ມ ({(visible.length - limit).toLocaleString()})</button>}
  </div>;
}
