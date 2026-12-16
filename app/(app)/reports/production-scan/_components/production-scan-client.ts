"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { authenticatedFetch } from "@/lib/authenticated-fetch";
import { PRODUCTION_SCAN_ERROR_MESSAGES, type ProductionScanPayload } from "@/lib/production-scan";

export async function callProductionScanApi<T>(init?: RequestInit & { query?: string }): Promise<T> {
  const response = await authenticatedFetch(`/api/reports/production-scan${init?.query ? `?${init.query}` : ""}`, {
    ...init,
    cache: "no-store",
    headers: { "Content-Type": "application/json", ...init?.headers },
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw Object.assign(new Error(PRODUCTION_SCAN_ERROR_MESSAGES[payload.error] || payload.error || "ໂຫຼດຂໍ້ມູນບໍ່ສຳເລັດ"), { code: payload.error as string | undefined });
  }
  return payload as T;
}

// Loads one month of scan credits (Laos time). reload(true) keeps the current data on screen.
export function useProductionScanMonth(year: number, month: number) {
  const version = useRef(0);
  const [data, setData] = useState<ProductionScanPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const reload = useCallback(async (background = false) => {
    const current = ++version.current;
    if (!background) setLoading(true);
    try {
      const payload = await callProductionScanApi<ProductionScanPayload>({ query: new URLSearchParams({ year: String(year), month: String(month) }).toString() });
      if (current !== version.current) return;
      setData(payload);
      setError("");
    } catch (err) {
      if (current === version.current) setError(err instanceof Error ? err.message : "ໂຫຼດຂໍ້ມູນບໍ່ສຳເລັດ");
    } finally {
      if (current === version.current) setLoading(false);
    }
  }, [year, month]);

  useEffect(() => {
    const timer = setTimeout(() => void reload(), 0);
    return () => clearTimeout(timer);
  }, [reload]);

  return { data, loading, error, reload };
}

export function currentLaosMonth() {
  const [year, month] = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Vientiane" }).split("-").map(Number);
  return { year, month };
}
