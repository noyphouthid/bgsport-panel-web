import type { SupabaseClient } from "@supabase/supabase-js";
import { BUILTIN_CARRIERS, type Carrier } from "@/lib/transport-branches";

export const SHIPPING_CARRIER_MIGRATION = "20270105_manage_shipping_carriers.sql";
export type CarrierRow = { company: string; name: string; is_custom: boolean; is_active: boolean };

/** Built-in carriers keep their names from code; the database decides only whether they are offered. */
export function mergeCarriers(rows: readonly CarrierRow[]): Carrier[] {
  const byCompany = new Map(rows.map((row) => [row.company, row]));
  const builtin = BUILTIN_CARRIERS.map((carrier) => ({ ...carrier, isActive: byCompany.get(carrier.company)?.is_active ?? true }));
  const known = new Set(builtin.map((carrier) => carrier.company));
  const custom = rows.filter((row) => !known.has(row.company)).map(toCustomCarrier).sort((a, b) => a.name.localeCompare(b.name, "lo"));
  return [...builtin, ...custom];
}
const toCustomCarrier = (row: CarrierRow): Carrier => ({ id: row.company, company: row.company, name: row.name, transporter: row.name, sourceUrl: "", isActive: row.is_active, isCustom: true });

/** Before the migration only the built-in carriers exist. */
export async function loadCarriers(db: Pick<SupabaseClient, "from">): Promise<{ carriers: Carrier[]; ready: boolean }> {
  const { data, error } = await db.from("shipping_carriers").select("company,name,is_custom,is_active").order("company").returns<CarrierRow[]>();
  if (error && ["42P01", "PGRST205"].includes(error.code)) return { carriers: BUILTIN_CARRIERS, ready: false };
  if (error) throw error;
  return { carriers: mergeCarriers(data ?? []), ready: true };
}

const nameKey = (value: string) => value.normalize("NFKC").toLowerCase().replace(/\s+/g, "");

export function validateCarrierName(input: unknown, carriers: readonly Carrier[], exceptId?: string): { error: string } | { value: string } {
  const value = typeof input === "string" ? input.normalize("NFC").replace(/[\u200b-\u200d\ufeff]/g, "").replace(/\s+/g, " ").trim() : "";
  if (!value || value.length > 60) return { error: "ກະລຸນາປ້ອນຊື່ຂົນສົ່ງ (ບໍ່ເກີນ 60 ຕົວອັກສອນ)" };
  // Bills keep carrier names in a list, so list punctuation is not allowed.
  if (/[,{}"\\]/.test(value)) return { error: "ຊື່ຂົນສົ່ງໃຊ້ , { } \" \\ ບໍ່ໄດ້" };
  if (carriers.some((carrier) => carrier.id !== exceptId && [carrier.name, carrier.transporter].some((name) => nameKey(name) === nameKey(value)))) return { error: "ມີຂົນສົ່ງນີ້ຢູ່ແລ້ວ" };
  return { value };
}
