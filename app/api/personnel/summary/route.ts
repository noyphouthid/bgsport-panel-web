import type { NextRequest } from "next/server";
import { monthsBack, summarize } from "@/lib/pay-slips";
import { personnelError } from "@/lib/personnel";
import { fail, loadPaySlips, ok, personnelSetup } from "@/lib/personnel-server";

// Totals for the six months ending at ?month=YYYY-MM. Only department totals
// are sent: this page can be granted without the one showing each salary.
export async function GET(req: NextRequest) {
  const { db, error } = await personnelSetup(req, "/personnel/summary");
  if (!db) return error;
  const month = req.nextUrl.searchParams.get("month") || "";
  if (!/^[1-9]\d{3}-(0[1-9]|1[0-2])$/.test(month)) return fail("ເດືອນບໍ່ຖືກຕ້ອງ", 400);
  const slips = await loadPaySlips(db, monthsBack(month, 6)[5], month);
  if (slips.error) return fail(personnelError(slips.error.message), 500);
  return ok({ month, rows: summarize(slips.data) });
}
