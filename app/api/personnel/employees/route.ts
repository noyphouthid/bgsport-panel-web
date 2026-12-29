import type { NextRequest } from "next/server";
import { isUuid, personnelError, validateEmployee } from "@/lib/personnel";
import { fail, ok, personnelSetup, readBody } from "@/lib/personnel-server";

const PAGE = "/personnel/employees";
const COLUMNS = "id,employee_code,full_name,birth_date,phone,email,document_type,document_number,address,note,department_id,job_title,"
  + "start_date,end_date,base_salary,overtime_rate,pay_method,bank_name,bank_account_name,bank_account_number,is_active,"
  + "benefits:hr_employee_benefits(benefit_id,amount),files:hr_employee_files(id,file_name,size_bytes)";

// Employees plus the departments and benefits their form chooses from.
export async function GET(req: NextRequest) {
  const { db, error } = await personnelSetup(req, PAGE);
  if (!db) return error;
  const [employees, departments, benefits] = await Promise.all([
    db.from("hr_employees").select(COLUMNS).order("employee_code"),
    db.from("hr_departments").select("id,code,name,is_active").order("code"),
    db.from("hr_benefits").select("id,code,name,kind,is_taxable,is_active").order("kind").order("code"),
  ]);
  const failed = employees.error ?? departments.error ?? benefits.error;
  if (failed) return fail(personnelError(failed.message), 500);
  return ok({ employees: employees.data, departments: departments.data, benefits: benefits.data });
}

async function save(req: NextRequest, update: boolean) {
  const { db, actor, error } = await personnelSetup(req, PAGE);
  if (!db) return error;
  const body = await readBody(req);
  if (!body || (update && !isUuid(body.id))) return fail("ຂໍ້ມູນບໍ່ຖືກຕ້ອງ", 400);
  const checked = validateEmployee(body);
  if ("error" in checked) return fail(checked.error, 400);
  const result = await db.rpc("hr_save_employee", {
    p_id: update ? body.id : null, p_employee: checked.value.employee, p_benefits: checked.value.benefits, p_actor: actor.profileId,
  });
  if (result.error) return fail(personnelError(result.error.message), result.error.code === "23505" ? 409 : 500);
  return ok({ id: result.data });
}

export const POST = (req: NextRequest) => save(req, false);
// Employees are switched off, not deleted, so their pay history keeps a name.
export const PATCH = (req: NextRequest) => save(req, true);
