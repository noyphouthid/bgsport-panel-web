"use client";
import { useEffect, useMemo, useState } from "react";
import { Check, Copy, Search, Truck, X } from "lucide-react";
import { describeRank, locate, placeOf, type useDirectories } from "../../_components/branch-directories";
import type { DirectoryRow } from "@/lib/branch-directory";
import { buildVillageSearch, parseLaosVillages, rankBranches, searchDistricts, searchVillages, type LaosVillage } from "@/lib/laos-villages";
import type { Carrier } from "@/lib/transport-branches";

const NEARBY_KM = 30;
const PER_CARRIER = 3;

/** Every carrier's nearest branches to a village, or all of them in a district, ready to copy. */
export function NearbyBranches({ carriers, directories, errors, copied, onCopy }: Pick<ReturnType<typeof useDirectories>, "directories" | "errors"> & {
  carriers: Carrier[];
  copied: string;
  onCopy: (row: DirectoryRow & { id: string }) => void;
}) {
  const [villages, setVillages] = useState<Map<string, LaosVillage[]> | null>(null);
  const [failed, setFailed] = useState(false);
  const [query, setQuery] = useState("");
  const [districtCode, setDistrictCode] = useState("");
  const [village, setVillage] = useState<LaosVillage | null>(null);
  useEffect(() => {
    let cancelled = false;
    import("@/lib/data/laos-villages.json")
      .then((data) => { if (!cancelled) setVillages(parseLaosVillages(data.default)); })
      .catch(() => { if (!cancelled) setFailed(true); });
    return () => { cancelled = true; };
  }, []);
  const entries = useMemo(() => (villages ? buildVillageSearch(villages, placeOf) : []), [villages]);
  const results = useMemo(() => searchVillages(entries, query), [entries, query]);
  const districts = useMemo(() => searchDistricts(query), [query]);
  const districtVillages = useMemo(() => [...(villages?.get(districtCode) ?? [])].sort((a, b) => a.name.localeCompare(b.name, "lo")), [villages, districtCode]);
  const nearby = useMemo(() => (districtCode ? carriers.map((carrier) => {
    const ranked = rankBranches((directories[carrier.id]?.branches ?? []).map(locate), districtCode, village);
    return {
      carrier,
      near: village
        ? ranked.filter((row) => row.inVillage || row.sameDistrict || (row.km !== null && row.km <= NEARBY_KM)).slice(0, PER_CARRIER)
        : ranked.filter((row) => row.sameDistrict),
    };
  }) : []), [carriers, directories, districtCode, village]);
  const pick = (district: string, next: LaosVillage | null = null) => { setDistrictCode(district); setVillage(next); setQuery(""); };
  // Enter takes what is listed first.
  const pickFirst = () => { if (districts[0]) pick(districts[0].code); else if (results[0]) pick(results[0].districtCode, results[0]); };

  return <section aria-label="ສາຂາໃກ້ບ້ານ" className="rounded-2xl border border-[var(--theme-border)] bg-[var(--theme-surface)] p-4" data-unsaved-ignore="true">
    <h2 className="flex items-center gap-2 font-bold"><Truck size={18}/>{village ? `ສາຂາໃກ້ບ້ານ ${village.name}` : districtCode ? `ສາຂາໃນເມືອງ ${placeOf(districtCode)}` : "ສາຂາໃກ້ບ້ານ / ເມືອງ"}</h2>
    <p className="mt-1 text-xs text-[var(--theme-muted)]">{village ? `${placeOf(village.districtCode)} · ໄລຍະທາງເປັນເສັ້ນຊື່ຈາກບ້ານ ບໍ່ແມ່ນໄລຍະທາງຂັບລົດ` : districtCode ? "ເລືອກບ້ານ ເພື່ອຈັດລຽງຕາມໄລຍະທາງ" : "ຄົ້ນຫາບ້ານ ຫຼືເມືອງຂອງລູກຄ້າ ເພື່ອທຽບສາຂາຂອງແຕ່ລະຂົນສົ່ງ"}</p>
    <div className="mt-3 flex flex-wrap gap-2">
      <div className="relative min-w-0 flex-1 basis-64">
        <Search size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[var(--theme-muted)]" aria-hidden/>
        <input aria-label="ຄົ້ນຫາບ້ານ ຫຼືເມືອງ" value={query} autoComplete="off" disabled={!villages}
          placeholder={failed ? "ໂຫຼດລາຍຊື່ບ້ານບໍ່ສຳເລັດ" : "ພິມຊື່ບ້ານ ຫຼືເມືອງ ເຊັ່ນ ດົງໂດກ, ໄຊທານີ"}
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={(event) => { if (event.key === "Enter") pickFirst(); if (event.key === "Escape") setQuery(""); }}
          className="w-full rounded-xl border border-[var(--theme-border)] bg-[var(--theme-surface)] py-2.5 pl-9 pr-3 text-sm disabled:opacity-50"/>
      </div>
      {districtCode && <select aria-label="ເລືອກບ້ານ" value={village?.code ?? ""} onChange={(event) => setVillage(districtVillages.find((item) => item.code === event.target.value) ?? null)} className="min-w-0 flex-1 rounded-xl border border-[var(--theme-border)] bg-[var(--theme-surface)] px-3 py-2.5 text-sm sm:max-w-56">
        <option value="">ທຸກບ້ານໃນເມືອງ</option>
        {districtVillages.map((item) => <option key={item.code} value={item.code}>{item.name}</option>)}
      </select>}
      {districtCode && <button type="button" onClick={() => pick("")} className="inline-flex shrink-0 items-center gap-1 rounded-xl border border-[var(--theme-border)] px-3 text-sm"><X size={16}/>ລ້າງ</button>}
    </div>
    {query.trim() && villages && <ul aria-label="ຜົນຄົ້ນຫາບ້ານ ແລະເມືອງ" className="mt-1 max-h-64 overflow-auto rounded-xl border border-[var(--theme-border)]">
      {districts.map((item) => <li key={item.code}><button type="button" onClick={() => pick(item.code)} className="w-full px-3 py-2 text-left text-sm hover:bg-[var(--theme-border)]"><b>ເມືອງ {item.name}</b> <span className="text-[var(--theme-muted)]">{placeOf(item.code).split(" · ")[1]} · ທຸກສາຂາໃນເມືອງ</span></button></li>)}
      {results.map((item) => <li key={item.code}><button type="button" onClick={() => pick(item.districtCode, item)} className="w-full px-3 py-2 text-left text-sm hover:bg-[var(--theme-border)]"><b>ບ້ານ {item.name}</b> <span className="text-[var(--theme-muted)]">{placeOf(item.districtCode)}</span></button></li>)}
      {!results.length && !districts.length && <li className="px-3 py-2 text-sm text-[var(--theme-muted)]">ບໍ່ພົບບ້ານ ຫຼືເມືອງນີ້</li>}
    </ul>}
    {districtCode && <div className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
      {nearby.map(({ carrier, near }) => {
        const directory = directories[carrier.id], failure = errors[carrier.id];
        // A carrier without any branches yet has nothing to compare.
        if (directory && !directory.branches.length) return null;
        return <div key={carrier.id} role="group" aria-label={carrier.name} className="min-w-0 rounded-xl border border-[var(--theme-border)] p-3">
          <h3 className="text-sm font-bold">{carrier.name}{!village && near.length > 0 && <span className="ml-2 text-xs font-normal text-[var(--theme-muted)]">{near.length.toLocaleString()} ສາຂາ</span>}</h3>
          {near.length ? <ul className="mt-2 max-h-80 space-y-2 overflow-auto">
            {near.map((row) => {
              const id = `${carrier.id}:${row.branch.id}`;
              return <li key={id} className="flex items-start justify-between gap-2 rounded-lg border border-[var(--theme-border)] px-3 py-2 text-sm">
                <div className="min-w-0">
                  <p className="break-words font-bold">{row.branch.name}</p>
                  <p className={`text-xs ${row.inVillage ? "font-bold text-emerald-700" : "text-[var(--theme-muted)]"}`}>{village ? [describeRank(row), !row.sameDistrict && row.branch.district].filter(Boolean).join(" · ") : row.branch.village && `ບ້ານ ${row.branch.village}`}</p>
                </div>
                <button type="button" aria-label={`ຄັດລອກ ${row.branch.name}`} title="ຄັດລອກ" onClick={() => onCopy({ id, carrier: carrier.name, branch: row.branch })} className="shrink-0 rounded-lg border border-[var(--theme-border)] p-2">{copied === id ? <Check size={16}/> : <Copy size={16}/>}</button>
              </li>;
            })}
          </ul> : <p className="mt-2 text-xs text-[var(--theme-muted)]">{failure ? "ໂຫຼດສາຂາບໍ່ສຳເລັດ" : directory ? village ? "ບໍ່ມີສາຂາໃກ້ບ້ານນີ້" : "ບໍ່ມີສາຂາໃນເມືອງນີ້" : "ກຳລັງໂຫຼດ…"}</p>}
        </div>;
      })}
    </div>}
  </section>;
}
