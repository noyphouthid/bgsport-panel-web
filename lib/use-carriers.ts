"use client";
import { useCallback, useEffect, useState } from "react";
import { authenticatedFetch } from "@/lib/authenticated-fetch";
import { BUILTIN_CARRIERS, type Carrier } from "@/lib/transport-branches";

/** All carriers, hidden ones too. The built-in carriers stay usable when loading fails. */
export function useCarriers() {
  const [state, setState] = useState<{ carriers: Carrier[]; loaded: boolean; ready: boolean; error: string }>({ carriers: BUILTIN_CARRIERS, loaded: false, ready: true, error: "" });
  const reload = useCallback(async () => {
    try {
      const response = await authenticatedFetch("/api/shipping-carriers");
      const data = await response.json();
      if (!response.ok || !Array.isArray(data.carriers)) throw new Error(data.error || "ໂຫຼດລາຍຊື່ຂົນສົ່ງບໍ່ສຳເລັດ");
      setState({ carriers: data.carriers, loaded: true, ready: data.ready !== false, error: "" });
    } catch (cause) {
      setState((current) => ({ ...current, loaded: true, error: cause instanceof Error ? cause.message : "ໂຫຼດລາຍຊື່ຂົນສົ່ງບໍ່ສຳເລັດ" }));
    }
  }, []);
  useEffect(() => {
    const timer = setTimeout(() => { void reload(); }, 0);
    return () => clearTimeout(timer);
  }, [reload]);
  return { ...state, reload };
}
