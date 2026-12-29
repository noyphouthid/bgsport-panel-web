import type { NextRequest } from "next/server";
import { personnelError, validateBenefit } from "@/lib/personnel";
import { fail, ok, personnelSetup, readBody, saveListRow } from "@/lib/personnel-server";

const PAGE = "/personnel/benefits";

export async function GET(req: NextRequest) {
  const { db, error } = await personnelSetup(req, PAGE);
  if (!db) return error;
  const result = await db.from("hr_benefits").select("id,code,name,kind,is_taxable,is_active").order("kind").order("code");
  if (result.error) return fail(personnelError(result.error.message), 500);
  return ok({ benefits: result.data });
}

export async function POST(req: NextRequest) {
  const { db, error } = await personnelSetup(req, PAGE);
  return db ? saveListRow(db, "hr_benefits", await readBody(req), validateBenefit, false) : error;
}

// Benefits are never deleted, because employees and payslips refer to them.
export async function PATCH(req: NextRequest) {
  const { db, error } = await personnelSetup(req, PAGE);
  return db ? saveListRow(db, "hr_benefits", await readBody(req), validateBenefit, true) : error;
}
