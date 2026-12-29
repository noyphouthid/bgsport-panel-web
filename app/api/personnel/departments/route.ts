import type { NextRequest } from "next/server";
import { personnelError, validateDepartment } from "@/lib/personnel";
import { fail, ok, personnelSetup, readBody, saveListRow } from "@/lib/personnel-server";

const PAGE = "/personnel/departments";

// Every department with its number of active employees.
export async function GET(req: NextRequest) {
  const { db, error } = await personnelSetup(req, PAGE);
  if (!db) return error;
  const [departments, employees] = await Promise.all([
    db.from("hr_departments").select("id,code,name,is_active").order("code"),
    db.from("hr_employees").select("department_id").eq("is_active", true),
  ]);
  const failed = departments.error ?? employees.error;
  if (failed) return fail(personnelError(failed.message), 500);
  return ok({
    departments: (departments.data ?? []).map((row) => ({
      ...row, employee_count: (employees.data ?? []).filter((employee) => employee.department_id === row.id).length,
    })),
  });
}

export async function POST(req: NextRequest) {
  const { db, error } = await personnelSetup(req, PAGE);
  return db ? saveListRow(db, "hr_departments", await readBody(req), validateDepartment, false) : error;
}

// Departments are never deleted, because employees point at them; switch them off.
export async function PATCH(req: NextRequest) {
  const { db, error } = await personnelSetup(req, PAGE);
  return db ? saveListRow(db, "hr_departments", await readBody(req), validateDepartment, true) : error;
}
