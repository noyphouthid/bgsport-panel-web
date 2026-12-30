"use client";

import { useEffect, useId, useMemo, useState } from "react";
import Link from "next/link";
import { MapPin, RefreshCw, Search } from "lucide-react";
import { describeRank, districtPlaces, locate, placeOf, useDirectories } from "./branch-directories";
import {
  addressForTransportBranch,
  type BranchProvider,
  type TransportAddress,
  type TransportBranch,
} from "@/lib/transport-branches";
import { canonicalLaosLocation, LAOS_DISTRICTS, resolveLaosDistrict } from "@/lib/laos-districts";
import { LAOS_PROVINCES, resolveLaosProvince } from "@/lib/laos-provinces";
import { buildVillageSearch, parseLaosVillages, rankBranches, searchVillages, type LaosVillage } from "@/lib/laos-villages";
import { isPassengerBusTransport, PASSENGER_BUS_TRANSPORTER, TRANSPORTERS } from "@/lib/transport-notes";
import { useCarriers } from "@/lib/use-carriers";
import { useViewerProfile } from "@/lib/viewer-profile";

const inputClass =
  "mt-1.5 w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-sm font-medium text-slate-900 outline-none focus:ring-2 focus:ring-orange-500 disabled:bg-slate-100";
const labelClass = "block text-sm font-bold text-slate-700";

export function TransportBranchPicker({
  value,
  onChange,
  disabled = false,
}: {
  value: TransportAddress;
  onChange: (value: TransportAddress) => void;
  disabled?: boolean;
}) {
  const id = useId();
  const viewer = useViewerProfile();
  const canAddBranches = viewer?.role === "superadmin" || viewer?.role === "manager";
  const carrier =
    value.transporters.length === 1
      ? value.transporters[0]
      : value.transporters.length > 1
        ? "legacy-multiple"
        : "";
  const { carriers } = useCarriers();
  // Hidden carriers are not offered, but a bill that already uses one still works.
  const selectedCarrier = carriers.find((item) => item.transporter === carrier || item.name === carrier) ?? null;
  const provider = selectedCarrier?.id ?? null;
  const offered = carriers.filter((item) => item.isActive);
  const carrierOptions = [
    ...TRANSPORTERS.filter((name) => name !== PASSENGER_BUS_TRANSPORTER).flatMap((name) => offered.filter((item) => item.transporter === name)),
    ...offered.filter((item) => item.isCustom),
    ...offered.filter((item) => item.transporter === PASSENGER_BUS_TRANSPORTER),
  ];
  const passengerBus = isPassengerBusTransport(value.transporters);
  const [villages, setVillages] = useState<Map<string, LaosVillage[]> | null>(null);
  const [villagesFailed, setVillagesFailed] = useState(false);
  const [villageQuery, setVillageQuery] = useState("");
  const [search, setSearch] = useState("");

  useEffect(() => {
    if (disabled) return;
    let cancelled = false;
    import("@/lib/data/laos-villages.json")
      .then((data) => { if (!cancelled) setVillages(parseLaosVillages(data.default)); })
      .catch(() => { if (!cancelled) setVillagesFailed(true); });
    return () => { cancelled = true; };
  }, [disabled]);

  // Old bills may hold free text: show its official name when it is known, and
  // the original text otherwise. Nothing is rewritten until the user picks.
  const destination = canonicalLaosLocation(value.province, value.city);
  const destinationProvince = resolveLaosProvince(destination.province);
  const destinationDistricts = LAOS_DISTRICTS.filter((d) => d.provinceId === destinationProvince?.id);
  const districtVillages = useMemo(
    () => (destination.districtCode ? [...(villages?.get(destination.districtCode) ?? [])].sort((a, b) => a.name.localeCompare(b.name, "lo")) : []),
    [villages, destination.districtCode],
  );
  const village = districtVillages.find((item) => item.code === value.villageCode) ?? null;

  const searchEntries = useMemo(() => (villages ? buildVillageSearch(villages, (code) => placeOf(code)) : []), [villages]);
  const villageResults = useMemo(() => searchVillages(searchEntries, villageQuery), [searchEntries, villageQuery]);

  const { directories, errors, retry } = useDirectories(!disabled && provider ? [provider] : []);
  const ranked = useMemo(() => {
    const rows = new Map(Object.entries(directories).map(([key, item]) => [key, rankBranches((item?.branches ?? []).map(locate), destination.districtCode, village)]));
    return (key: BranchProvider) => rows.get(key) ?? [];
  }, [directories, destination.districtCode, village]);

  const directory = provider ? directories[provider] : undefined;
  const needle = search.trim().normalize("NFC").toLowerCase();
  const results = provider
    ? ranked(provider).filter(({ branch }) => `${branch.name} ${branch.code} ${branch.district} ${branch.province}`.normalize("NFC").toLowerCase().includes(needle))
    : [];
  const selected =
    (provider ? ranked(provider) : []).find(
      ({ branch: b }) =>
        b.name === value.branch &&
        b.code === value.branchCode &&
        b.district === destination.district &&
        b.province === destination.province,
    )?.branch.id || "";
  const branchRows = selected && !results.some(({ branch }) => branch.id === selected) && provider
    ? [...ranked(provider).filter(({ branch }) => branch.id === selected), ...results]
    : results;

  // Moving to another district drops a branch picked from a directory, so a bill
  // cannot keep a branch in the wrong place. Text typed on an old bill is kept.
  function setDestination(next: { province: string; city: string; village?: LaosVillage | null }) {
    const moved = next.province !== destination.province || next.city !== destination.district;
    onChange({
      ...value,
      province: next.province,
      city: next.city,
      village: next.village?.name ?? "",
      villageCode: next.village?.code ?? "",
      ...(moved && (value.branchCode || selected) ? { branch: "", branchCode: "" } : {}),
    });
  }
  function pickVillage(next: LaosVillage) {
    const place = districtPlaces.get(next.districtCode);
    if (!place) return;
    setDestination({ province: place.province, city: place.district, village: next });
    setVillageQuery("");
  }
  // The address on the bill is where the carrier drops the parcel: keep the
  // customer's village inside the same district, else use the branch's own.
  function pickBranch(from: string, branch: TransportBranch) {
    const keep = !!village && village.districtCode === branch.districtCode;
    const next = keep ? village : branch.villageCode ? villages?.get(branch.villageCode.slice(0, 4))?.find((item) => item.code === branch.villageCode) : null;
    onChange({ ...addressForTransportBranch(from, branch), village: next?.name ?? "", villageCode: next?.code ?? "" });
  }

  return (
    <div className="space-y-4" data-transport-branch-picker>
      <section aria-label="ປາຍທາງ" className="rounded-2xl border border-slate-200 bg-slate-50 p-4">
        <h3 className="flex items-center gap-2 text-sm font-black text-slate-900"><MapPin size={16} />ປາຍທາງ</h3>
        {!disabled ? (
          <div className="mt-3" data-unsaved-ignore="true">
            <label className={labelClass} htmlFor={`${id}-village-search`}>ຄົ້ນຫາບ້ານ</label>
            <div className="relative">
              <Search size={16} className="pointer-events-none absolute left-3 top-1/2 mt-[3px] -translate-y-1/2 text-slate-400" aria-hidden />
              <input
                id={`${id}-village-search`}
                className={`${inputClass} pl-9`}
                value={villageQuery}
                autoComplete="off"
                disabled={!villages}
                placeholder={villagesFailed ? "ໂຫຼດລາຍຊື່ບ້ານບໍ່ສຳເລັດ" : "ພິມຊື່ບ້ານ ຕາມດ້ວຍເມືອງກໍໄດ້ ເຊັ່ນ ດົງໂດກ ໄຊທານີ"}
                onChange={(event) => setVillageQuery(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter") { event.preventDefault(); if (villageResults[0]) pickVillage(villageResults[0]); }
                  if (event.key === "Escape") setVillageQuery("");
                }}
              />
            </div>
            {villageQuery.trim() && villages ? (
              <ul aria-label="ຜົນຄົ້ນຫາບ້ານ" className="mt-1 max-h-64 overflow-auto rounded-xl border border-slate-200 bg-white shadow-sm">
                {villageResults.map((item) => (
                  <li key={item.code}>
                    <button type="button" onClick={() => pickVillage(item)} className="w-full px-3 py-2 text-left text-sm hover:bg-orange-50">
                      <b>{item.name}</b> <span className="text-slate-500">{placeOf(item.districtCode)}</span>
                    </button>
                  </li>
                ))}
                {!villageResults.length ? <li className="px-3 py-2 text-sm text-slate-500">ບໍ່ພົບບ້ານນີ້ ກະລຸນາເລືອກແຂວງ ແລະເມືອງ</li> : null}
              </ul>
            ) : null}
          </div>
        ) : null}
        <div className="mt-3 grid gap-3 sm:grid-cols-3">
          <div>
            <label htmlFor={`${id}-province`} className={labelClass}>ແຂວງ</label>
            <select
              id={`${id}-province`}
              className={inputClass}
              value={destination.province}
              disabled={disabled}
              onChange={(event) => setDestination({ province: event.target.value, city: resolveLaosDistrict(event.target.value, value.city)?.name ?? "" })}
            >
              <option value="">ເລືອກແຂວງ</option>
              {destination.province && !destinationProvince ? <option value={destination.province}>{destination.province} (ຂໍ້ມູນເດີມ)</option> : null}
              {LAOS_PROVINCES.map((p) => <option key={p.id} value={p.name}>{p.name}</option>)}
            </select>
          </div>
          <div>
            <label htmlFor={`${id}-city`} className={labelClass}>ເມືອງ</label>
            <select
              id={`${id}-city`}
              className={inputClass}
              value={destination.district}
              disabled={disabled || (!destinationProvince && !destination.district)}
              onChange={(event) => setDestination({ province: destination.province, city: event.target.value })}
            >
              <option value="">{destinationProvince ? "ເລືອກເມືອງ" : "ເລືອກແຂວງກ່ອນ"}</option>
              {destination.district && !destination.districtCode ? <option value={destination.district}>{destination.district} (ຂໍ້ມູນເດີມ)</option> : null}
              {destinationDistricts.map((d) => <option key={d.code} value={d.name}>{d.name}</option>)}
            </select>
          </div>
          <div>
            <label htmlFor={`${id}-village`} className={labelClass}>ບ້ານ</label>
            <select
              id={`${id}-village`}
              className={inputClass}
              value={value.villageCode}
              disabled={disabled || !districtVillages.length}
              onChange={(event) => setDestination({ province: destination.province, city: destination.district, village: districtVillages.find((item) => item.code === event.target.value) })}
            >
              <option value="">{destination.districtCode ? "ບໍ່ລະບຸບ້ານ" : "ເລືອກເມືອງກ່ອນ"}</option>
              {value.villageCode && !village ? <option value={value.villageCode}>{value.village || value.villageCode}</option> : null}
              {districtVillages.map((item) => <option key={item.code} value={item.code}>{item.name}</option>)}
            </select>
          </div>
        </div>
      </section>

      <div>
        <label className={labelClass} htmlFor={`${id}-carrier`}>ຝາກຂົນສົ່ງ</label>
        <select
          id={`${id}-carrier`}
          className={inputClass}
          value={carrier}
          disabled={disabled}
          onChange={(event) => {
            setSearch("");
            onChange({ ...value, branch: "", branchCode: "", transporters: event.target.value ? [event.target.value] : [] });
          }}
        >
          <option value="">ເລືອກຂົນສົ່ງ</option>
          {carrierOptions.map((item) => <option key={item.id} value={item.transporter}>{item.name}</option>)}
          {carrier === "legacy-multiple" ? (
            <option value={carrier}>{value.transporters.join(", ")} (ບິນເກົ່າ)</option>
          ) : carrier && !carrierOptions.some((item) => item.transporter === carrier) ? (
            <option value={carrier}>{carrier}</option>
          ) : null}
        </select>
      </div>

      <div className="rounded-xl border border-slate-200 bg-white p-3">
        <div className="grid gap-3 sm:grid-cols-2">
          {provider && !disabled ? (
            <div data-unsaved-ignore="true">
              <label className={labelClass} htmlFor={`${id}-search`}>ຄົ້ນຫາຊື່ ຫຼືລະຫັດສາຂາ</label>
              <input id={`${id}-search`} className={inputClass} value={search} disabled={!directory} onChange={(event) => setSearch(event.target.value)} placeholder="ພິມຊື່ສາຂາ / ລະຫັດ" />
            </div>
          ) : null}
          <div className={provider && !disabled ? "" : "sm:col-span-2"}>
            <label className={labelClass} htmlFor={`${id}-branch-select`}>ສາຂາ</label>
            <select
              id={`${id}-branch-select`}
              className={inputClass}
              value={selected || (value.branch ? "saved" : "")}
              disabled={disabled || !provider}
              onChange={(event) => {
                if (event.target.value === "saved") return;
                const row = branchRows.find(({ branch }) => branch.id === event.target.value);
                if (row && selectedCarrier) pickBranch(selectedCarrier.transporter, row.branch);
                else onChange({ ...value, branch: "", branchCode: "" });
              }}
            >
              <option value="">{!provider ? "ເລືອກຂົນສົ່ງກ່ອນ" : directory && !results.length ? "ບໍ່ພົບສາຂາ" : "ເລືອກສາຂາ"}</option>
              {value.branch && !selected ? <option value="saved">{[value.branch, value.branchCode, "(ຂໍ້ມູນເດີມ)"].filter(Boolean).join(" · ")}</option> : null}
              {branchRows.map((row) => (
                <option key={row.branch.id} value={row.branch.id}>
                  {[describeRank(row), row.branch.name, row.branch.code, row.branch.district, row.branch.province].filter(Boolean).join(" · ")}
                </option>
              ))}
            </select>
          </div>
        </div>
        {provider && !disabled ? (
          errors[provider] ? (
            <div className="mt-3 text-sm text-red-700" role="alert">
              {errors[provider]}{" "}
              <button type="button" className="ml-2 font-bold underline" onClick={() => retry(provider)}>ລອງໃໝ່</button>
            </div>
          ) : !directory ? (
            <p className="mt-3 text-sm text-slate-600" role="status">ກຳລັງໂຫຼດສາຂາ…</p>
          ) : (
            <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-slate-600">
              <span>{results.length.toLocaleString()} ສາຂາ{destination.districtCode && results.length ? " · ສາຂາໃກ້ປາຍທາງຢູ່ເທິງສຸດ" : ""}</span>
              {canAddBranches ? (
                <Link href="/settings/shipping-branches" target="_blank" className="font-semibold text-orange-700 underline">ບໍ່ມີສາຂາ? ເພີ່ມໃນຕັ້ງຄ່າ</Link>
              ) : (
                <span>ບໍ່ມີສາຂາ? ແຈ້ງຜູ້ຈັດການໃຫ້ເພີ່ມໃນຕັ້ງຄ່າ</span>
              )}
              <button type="button" onClick={() => retry(provider)} className="inline-flex items-center gap-1 font-semibold text-orange-700 underline"><RefreshCw size={12} />ໂຫຼດລາຍຊື່ໃໝ່</button>
              {selectedCarrier?.sourceUrl ? (
                <a href={selectedCarrier.sourceUrl} target="_blank" rel="noopener noreferrer" className="font-semibold text-orange-700 underline">ເບິ່ງສາຂາ {selectedCarrier.name}</a>
              ) : null}
            </div>
          )
        ) : null}
      </div>
      {!disabled ? (
        <p className="text-xs text-slate-500">
          {passengerBus
            ? "ລົດໂດຍສານ ຕ້ອງເລືອກແຂວງ, ເມືອງ ແລະບ້ານ. ສາຂາເລືອກຫຼືບໍ່ກໍໄດ້."
            : "ເມືອງ ແລະແຂວງໃນໃບບິນ ແມ່ນບ່ອນຕັ້ງຂອງສາຂາ."}
        </p>
      ) : null}
    </div>
  );
}
