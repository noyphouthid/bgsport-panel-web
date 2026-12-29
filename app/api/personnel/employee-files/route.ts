import type { NextRequest } from "next/server";
import { EMPLOYEE_FILE_BUCKET, EMPLOYEE_FILE_MAX_BYTES, EMPLOYEE_FILE_TYPES, isUuid, personnelError } from "@/lib/personnel";
import { fail, ok, personnelSetup } from "@/lib/personnel-server";

const PAGE = "/personnel/employees";

// A short-lived link to one attached document.
export async function GET(req: NextRequest) {
  const { db, error } = await personnelSetup(req, PAGE);
  if (!db) return error;
  const id = req.nextUrl.searchParams.get("id");
  if (!isUuid(id)) return fail("ບໍ່ພົບໄຟລ໌", 400);
  const file = await db.from("hr_employee_files").select("path").eq("id", id).maybeSingle();
  if (file.error) return fail(personnelError(file.error.message), 500);
  if (!file.data) return fail("ບໍ່ພົບໄຟລ໌", 404);
  const link = await db.storage.from(EMPLOYEE_FILE_BUCKET).createSignedUrl(file.data.path, 300);
  return link.error ? fail(personnelError(link.error.message), 500) : ok({ url: link.data.signedUrl });
}

// Attach a document. Multipart form: employeeId, file.
export async function POST(req: NextRequest) {
  const { db, actor, error } = await personnelSetup(req, PAGE);
  if (!db) return error;
  const form = await req.formData().catch(() => null);
  const employeeId = form?.get("employeeId");
  const file = form?.get("file");
  if (!isUuid(employeeId) || !(file instanceof File) || !file.size) return fail("ຂໍ້ມູນບໍ່ຖືກຕ້ອງ", 400);
  if (!Object.hasOwn(EMPLOYEE_FILE_TYPES, file.type)) return fail("ຮອງຮັບສະເພາະ JPG, PNG, WEBP ຫຼື PDF", 400);
  if (file.size > EMPLOYEE_FILE_MAX_BYTES) return fail("ໄຟລ໌ໃຫຍ່ເກີນ 4 MB", 400);

  const path = `${employeeId}/${crypto.randomUUID()}.${EMPLOYEE_FILE_TYPES[file.type]}`;
  const bucket = db.storage.from(EMPLOYEE_FILE_BUCKET);
  const upload = await bucket.upload(path, await file.arrayBuffer(), { contentType: file.type, upsert: false });
  if (upload.error) return fail(personnelError(upload.error.message), 500);
  const row = await db.from("hr_employee_files")
    .insert({ employee_id: employeeId, path, file_name: file.name.slice(0, 200), size_bytes: file.size, uploaded_by_user_id: actor.profileId })
    .select("id,file_name,size_bytes").single();
  if (row.error) {
    await bucket.remove([path]);
    return fail(personnelError(row.error.message), 500);
  }
  return ok({ file: row.data });
}

export async function DELETE(req: NextRequest) {
  const { db, error } = await personnelSetup(req, PAGE);
  if (!db) return error;
  const id = req.nextUrl.searchParams.get("id");
  if (!isUuid(id)) return fail("ບໍ່ພົບໄຟລ໌", 400);
  const row = await db.from("hr_employee_files").delete().eq("id", id).select("path").maybeSingle();
  if (row.error) return fail(personnelError(row.error.message), 500);
  if (!row.data) return fail("ບໍ່ພົບໄຟລ໌", 404);
  await db.storage.from(EMPLOYEE_FILE_BUCKET).remove([row.data.path]);
  return ok({ id });
}
