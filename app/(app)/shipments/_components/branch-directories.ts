"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { authenticatedFetch } from "@/lib/authenticated-fetch";
import { LAOS_DISTRICTS } from "@/lib/laos-districts";
import { LAOS_PROVINCES } from "@/lib/laos-provinces";
import type { RankedBranch } from "@/lib/laos-villages";
import type { BranchProvider, TransportBranch, TransportBranchDirectory } from "@/lib/transport-branches";

const provinceNames = new Map<string, string>(LAOS_PROVINCES.map((province) => [province.id, province.name]));
export const districtPlaces = new Map(LAOS_DISTRICTS.map((district) => [district.code, { district: district.name, province: provinceNames.get(district.provinceId) || "" }]));
export const placeOf = (districtCode: string) => { const place = districtPlaces.get(districtCode); return place ? `${place.district} · ${place.province}` : ""; };

export const locate = (branch: TransportBranch) => ({ ...branch, districtCode: branch.districtCode ?? null, villageCode: branch.villageCode ?? null, lat: branch.lat ?? null, lon: branch.lon ?? null });
const formatKm = (km: number) => (km < 1 ? "ບໍ່ຮອດ 1 ກມ" : `${km.toFixed(km < 10 ? 1 : 0)} ກມ`);
export function describeRank(row: RankedBranch<TransportBranch>) {
  if (row.inVillage) return "ຢູ່ບ້ານນີ້";
  if (row.km !== null) return formatKm(row.km);
  return row.sameDistrict ? "ເມືອງດຽວກັນ" : "";
}

/** Branch directories, loaded once per carrier when first needed. */
export function useDirectories(wanted: readonly BranchProvider[]) {
  const [directories, setDirectories] = useState<Partial<Record<BranchProvider, TransportBranchDirectory>>>({});
  const [errors, setErrors] = useState<Partial<Record<BranchProvider, string>>>({});
  const requested = useRef(new Set<BranchProvider>());
  const load = useCallback(async (provider: BranchProvider) => {
    if (requested.current.has(provider)) return;
    requested.current.add(provider);
    try {
      const response = await authenticatedFetch(`/api/transport-branches?provider=${provider}`);
      const data = await response.json();
      if (!response.ok) throw new Error(data.message || "ໂຫຼດສາຂາບໍ່ສຳເລັດ");
      if (data.provider !== provider || !Array.isArray(data.branches)) throw new Error("ໂຫຼດສາຂາບໍ່ສຳເລັດ");
      setDirectories((current) => ({ ...current, [provider]: data }));
    } catch (cause) {
      setErrors((current) => ({ ...current, [provider]: cause instanceof Error ? cause.message : "ໂຫຼດສາຂາບໍ່ສຳເລັດ" }));
    }
  }, []);
  const key = wanted.join(",");
  useEffect(() => {
    for (const provider of key.split(",").filter(Boolean)) void load(provider);
  }, [key, load]);
  const retry = (provider: BranchProvider) => {
    requested.current.delete(provider);
    setErrors((current) => ({ ...current, [provider]: undefined }));
    void load(provider);
  };
  return { directories, errors, retry };
}
