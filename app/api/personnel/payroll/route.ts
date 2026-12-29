import type { NextRequest } from "next/server";
import { prNumber, validatePaySlip } from "@/lib/pay-slips";
import { payrollToday } from "@/lib/payroll-history";
import { isUuid, personnelError } from "@/lib/personnel";
import { fail, loadPaySlips, ok, personnelSetup, readBody } from "@/lib/personnel-server";

const PAGE = "/personnel/payroll";
const EMPLOYEE_COLUMNS = "id,employee_code,full_name,department_id,job_title,start_date,end_date,base_salary,overtime_rate,pay_method,bank_name,"
  + "is_active,benefits:hr_employee_benefits(benefit_id,amount)";

// A year of slips and closed old months, plus what the pay form chooses from.
// ?year=2026, or ?slip=<id> for the year that slip belongs to.
export async function GET(req: NextRequest) {
  const { db, error } = await personnelSetup(req, PAGE);
  if (!db) return error;
  const slipId = req.nextUrl.searchParams.get("slip");
  let year = req.nextUrl.searchParams.get("year") || payrollToday().slice(0, 4);
  if (slipId) {
    if (!isUuid(slipId)) return fail("ບໍ່ພົບໃບຈ່າຍນີ້", 404);
    const found = await db.from("hr_pay_slips").select("month_key").eq("id", slipId).maybeSingle();
    if (found.error) return fail(personnelError(found.error.message), 500);
    if (!found.data) return fail("ບໍ່ພົບໃບຈ່າຍນີ້", 404);
    year = String(found.data.month_key).slice(0, 4);
  }
  if (!/^[1-9]\d{3}$/.test(year)) return fail("ປີບໍ່ຖືກຕ້ອງ", 400);

  const [slips, employees, departments, benefits, last] = await Promise.all([
    loadPaySlips(db, `${year}-01`, `${year}-12`),
    db.from("hr_employees").select(EMPLOYEE_COLUMNS).order("employee_code"),
    db.from("hr_departments").select("id,code,name,is_active").order("code"),
    db.from("hr_benefits").select("id,code,name,kind,is_taxable,is_active").order("kind").order("code"),
    db.from("hr_pay_slips").select("number").order("number", { ascending: false }).limit(1).maybeSingle(),
  ]);
  const failed = slips.error ?? employees.error ?? departments.error ?? benefits.error ?? last.error;
  if (failed) return fail(personnelError(failed.message), 500);
  return ok({
    year, slips: slips.data, employees: employees.data,
    departments: departments.data, benefits: benefits.data, nextNo: prNumber(Number(last.data?.number ?? 0) + 1),
  });
}

const statusOf = (message: string) => (/hr_slip_not_found/.test(message) ? 404 : /hr_|duplicate key/.test(message) && !/does not exist|Could not find/.test(message) ? 409 : 500);

// Save a draft, or confirm payment with confirm: true.
export async function POST(req: NextRequest) {
  const { db, actor, error } = await personnelSetup(req, PAGE);
  if (!db) return error;
  const body = await readBody(req);
  if (!body || (body.id != null && (!isUuid(body.id) || !Number.isInteger(body.version)))) return fail("ຂໍ້ມູນບໍ່ຖືກຕ້ອງ", 400);
  const confirm = body.confirm === true;
  const checked = validatePaySlip(body, confirm);
  if ("error" in checked) return fail(checked.error, 400);
  const result = await db.rpc("hr_save_pay_slip", {
    p_id: body.id ?? null, p_version: body.id ? body.version : null, p_slip: checked.value.slip, p_lines: checked.value.lines,
    p_confirm: confirm, p_actor: actor.profileId,
  });
  if (result.error) return fail(personnelError(result.error.message), statusOf(result.error.message));
  return ok({ id: result.data });
}

// Cancel a whole slip, or one employee on it with lineId. Nothing is deleted.
export async function PATCH(req: NextRequest) {
  const { db, actor, error } = await personnelSetup(req, PAGE);
  if (!db) return error;
  const body = await readBody(req);
  const reason = typeof body?.reason === "string" ? body.reason.trim() : "";
  if (!body || !isUuid(body.slipId) || (body.lineId != null && !isUuid(body.lineId))) return fail("ຂໍ້ມູນບໍ່ຖືກຕ້ອງ", 400);
  if (!reason || reason.length > 500) return fail("ກະລຸນາປ້ອນເຫດຜົນ (ບໍ່ເກີນ 500 ຕົວອັກສອນ)", 400);
  const result = await db.rpc("hr_cancel_pay", { p_slip_id: body.slipId, p_line_id: body.lineId ?? null, p_reason: reason, p_actor: actor.profileId });
  if (result.error) return fail(personnelError(result.error.message), statusOf(result.error.message));
  return ok({ ok: true });
}
