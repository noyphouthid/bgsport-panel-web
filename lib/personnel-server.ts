import { NextResponse, type NextRequest } from "next/server";
import type { SupabaseClient } from "@supabase/supabase-js";
import { canAccessPath } from "@/lib/access-control";
import { getActorFromAuthHeader } from "@/lib/admin-api-auth";
import { oldRunsToSlips, type PaySlip } from "@/lib/pay-slips";
import { isUuid, personnelError, type Department } from "@/lib/personnel";
import { fetchAllReportRows } from "@/lib/report-query";
import { getSupabaseAdmin } from "@/lib/supabase-admin";
import { normalizeUserPermissionSettings } from "@/lib/user-permissions";

// Server-only helpers for /api/personnel. They use the service-role client, so
// every route must go through personnelSetup first.

const headers = { "Cache-Control": "private, no-store" };
export const ok = (body: unknown) => NextResponse.json(body, { headers });
export const fail = (error: string, status: number) => NextResponse.json({ error }, { status, headers });

/** Allows whoever may open the given page: a superadmin, or an accountant granted it. */
export async function personnelSetup(req: NextRequest, page: `/personnel/${string}`) {
  const actor = await getActorFromAuthHeader(req.headers.get("authorization"), ["superadmin", "accountant"]);
  const db = getSupabaseAdmin();
  if (!actor) return { error: fail("ບໍ່ມີສິດເຂົ້າໃຊ້", 403) };
  if (!db) return { error: fail("missing_server_env", 500) };
  if (actor.role !== "superadmin") {
    const { data, error } = await db.from("users").select("permission_settings").eq("id", actor.profileId).single();
    if (error || !canAccessPath(page, actor.role, normalizeUserPermissionSettings(data.permission_settings))) {
      return { error: fail("ບໍ່ມີສິດເຂົ້າໃຊ້", 403) };
    }
  }
  return { db, actor };
}

export async function readBody(req: NextRequest): Promise<Record<string, unknown> | null> {
  const body = await req.json().catch(() => null);
  return body && typeof body === "object" && !Array.isArray(body) ? body : null;
}

/** Create or update one row of a code/name list (departments, benefits). */
export async function saveListRow<T extends Omit<Department, "id">>(
  db: SupabaseClient, table: "hr_departments" | "hr_benefits", body: Record<string, unknown> | null,
  validate: (input: Record<string, unknown>) => { value: T } | { error: string }, update: boolean,
) {
  if (!body || (update && !isUuid(body.id))) return fail("ຂໍ້ມູນບໍ່ຖືກຕ້ອງ", 400);
  const checked = validate(body);
  if ("error" in checked) return fail(checked.error, 400);
  const query = update
    ? db.from(table).update({ ...checked.value, updated_at: new Date().toISOString() }).eq("id", body.id as string)
    : db.from(table).insert(checked.value);
  const { data, error } = await query.select("id").maybeSingle();
  if (error) return fail(personnelError(error.message), error.code === "23505" ? 409 : 500);
  return data ? ok({ id: data.id }) : fail("ບໍ່ພົບຂໍ້ມູນນີ້", 404);
}

const SLIP_COLUMNS = "id,pr_no,status,month_key,department_id,pay_date,due_date,period_start,period_end,title,tags,note,version,"
  + "cancelled_at,cancelled_by_name,cancel_reason,"
  + "lines:hr_pay_lines(id,position,employee_id,employee_code,full_name,department_id,department_name,job_title,note,base_salary,overtime_hours,"
  + "overtime_rate,overtime_pay,items,social_security,tax,gross,deduction,net,pay_method,bank_name,cancelled_at,cancelled_by_name,cancel_reason)";
type OldRuns = Parameters<typeof oldRunsToSlips>[0];

/** Slips and months closed in the old payroll, for pay months from..to (YYYY-MM). */
export async function loadPaySlips(db: SupabaseClient, fromMonth: string, toMonth: string) {
  const [slips, runs] = await Promise.all([
    fetchAllReportRows<PaySlip>((from, to) => db.from("hr_pay_slips").select(SLIP_COLUMNS)
      .gte("month_key", fromMonth).lte("month_key", toMonth)
      .order("number", { ascending: false }).order("position", { referencedTable: "hr_pay_lines" })
      .range(from, to).overrideTypes<PaySlip[], { merge: false }>()),
    fetchAllReportRows<OldRuns[number]>((from, to) => db.from("payroll_runs")
      .select("id,month_key,revision,payment_date,entries,payroll_months!inner(status)").eq("payroll_months.status", "closed")
      .gte("month_key", fromMonth).lte("month_key", toMonth)
      .order("month_key", { ascending: false }).order("revision", { ascending: false })
      .range(from, to).overrideTypes<OldRuns[number][], { merge: false }>()),
  ]);
  const error = slips.error ?? runs.error;
  return error ? { data: null, error } : { data: [...(slips.data ?? []), ...oldRunsToSlips(runs.data ?? [])], error: null };
}
