export type BenefitKind = "add" | "deduct";
export type PayMethod = "transfer" | "cash";
export type DocumentType = "id_card" | "family_book" | "passport";

export type Department = { id: string; code: string; name: string; is_active: boolean };
export type Benefit = Department & { kind: BenefitKind; is_taxable: boolean };
export type EmployeeBenefit = { benefit_id: string; amount: number };
export type EmployeeFile = { id: string; file_name: string; size_bytes: number };

export type EmployeeFields = {
  employee_code: string;
  full_name: string;
  birth_date: string | null;
  phone: string | null;
  email: string | null;
  document_type: DocumentType | null;
  document_number: string | null;
  address: string | null;
  note: string | null;
  department_id: string | null;
  job_title: string | null;
  start_date: string | null;
  end_date: string | null;
  base_salary: number;
  overtime_rate: number;
  pay_method: PayMethod | null;
  bank_name: string | null;
  bank_account_name: string | null;
  bank_account_number: string | null;
  is_active: boolean;
};
export type Employee = EmployeeFields & { id: string; benefits: EmployeeBenefit[]; files: EmployeeFile[] };

export const PERSONNEL_MIGRATION = "20261229_personnel.sql";
export const PAY_SLIPS_MIGRATION = "20261231_pay_slips.sql";
export const EMPLOYEE_FILE_BUCKET = "employee-files";
export const EMPLOYEE_FILE_MAX_BYTES = 4 * 1024 * 1024;
export const EMPLOYEE_FILE_TYPES: Record<string, string> = {
  "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "application/pdf": "pdf",
};

export const PAY_METHOD_LABELS: Record<PayMethod, string> = { transfer: "ເງິນໂອນ", cash: "ເງິນສົດ" };
export const BENEFIT_KIND_LABELS: Record<BenefitKind, string> = { add: "ເພີ່ມ", deduct: "ຫັກ" };
export const DOCUMENT_TYPE_LABELS: Record<DocumentType, string> = {
  id_card: "ບັດປະຈຳຕົວ", family_book: "ສຳມະໂນຄົວ", passport: "Passport",
};
export const BANKS = ["BCEL", "LDB", "JDB", "APB", "LVB", "ST Bank", "Indochina Bank"];

export const formatAmount = (value: number) => Number(value || 0).toLocaleString("en-US", { maximumFractionDigits: 2 });

type Checked<T> = { value: T } | { error: string };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isUuid = (value: unknown): value is string => typeof value === "string" && UUID.test(value);

const text = (value: unknown) => (typeof value === "string" ? value.trim() : "");
const optional = (value: unknown) => text(value) || null;

export function isDate(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(value);
}

/** A kip amount: a nonnegative number with at most two decimals. */
export function isAmount(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= 999_999_999_999
    && Math.abs(value * 100 - Math.round(value * 100)) < 0.001;
}

export function validateDepartment(input: Record<string, unknown>): Checked<Omit<Department, "id">> {
  const code = text(input.code);
  const name = text(input.name);
  if (!code) return { error: "ກະລຸນາປ້ອນລະຫັດ" };
  if (code.length > 20) return { error: "ລະຫັດຍາວເກີນ 20 ຕົວອັກສອນ" };
  if (!name) return { error: "ກະລຸນາປ້ອນຊື່" };
  if (name.length > 120) return { error: "ຊື່ຍາວເກີນ 120 ຕົວອັກສອນ" };
  return { value: { code, name, is_active: input.is_active !== false } };
}

export function validateBenefit(input: Record<string, unknown>): Checked<Omit<Benefit, "id">> {
  const base = validateDepartment(input);
  if ("error" in base) return base;
  if (input.kind !== "add" && input.kind !== "deduct") return { error: "ກະລຸນາເລືອກຊະນິດ" };
  return { value: { ...base.value, kind: input.kind, is_taxable: input.is_taxable !== false } };
}

export function validateEmployee(input: Record<string, unknown>): Checked<{ employee: EmployeeFields; benefits: EmployeeBenefit[] }> {
  const employee_code = text(input.employee_code);
  const full_name = text(input.full_name);
  const phone = text(input.phone);
  const start_date = text(input.start_date);
  const end_date = optional(input.end_date);
  const birth_date = optional(input.birth_date);
  const email = optional(input.email);
  if (!employee_code) return { error: "ກະລຸນາປ້ອນລະຫັດພະນັກງານ" };
  if (!full_name) return { error: "ກະລຸນາປ້ອນຊື່ພະນັກງານ" };
  if (!phone) return { error: "ກະລຸນາປ້ອນເບີໂທລະສັບ" };
  if (!start_date) return { error: "ກະລຸນາເລືອກວັນທີເຂົ້າເຮັດວຽກ" };
  if (!isUuid(input.department_id)) return { error: "ກະລຸນາເລືອກພະແນກ" };
  if ([start_date, end_date, birth_date].some((date) => date && !isDate(date))) return { error: "ວັນທີບໍ່ຖືກຕ້ອງ" };
  if (end_date && end_date < start_date) return { error: "ວັນທີເຊົາເຮັດວຽກຕ້ອງບໍ່ກ່ອນວັນທີເຂົ້າເຮັດວຽກ" };
  if (email && !/^\S+@\S+\.\S+$/.test(email)) return { error: "ອີເມລບໍ່ຖືກຕ້ອງ" };
  if (!isAmount(input.base_salary) || input.base_salary <= 0) return { error: "ກະລຸນາປ້ອນເງິນເດືອນພື້ນຖານ" };
  if (!isAmount(input.overtime_rate)) return { error: "ຄ່າ OT ບໍ່ຖືກຕ້ອງ" };
  if (input.pay_method !== "transfer" && input.pay_method !== "cash") return { error: "ກະລຸນາເລືອກວິທີຈ່າຍ" };

  const document_number = optional(input.document_number);
  const document_type = typeof input.document_type === "string" && Object.hasOwn(DOCUMENT_TYPE_LABELS, input.document_type)
    ? input.document_type as DocumentType : null;
  if (document_number && !document_type) return { error: "ກະລຸນາເລືອກປະເພດເອກະສານ" };

  const benefits: EmployeeBenefit[] = [];
  for (const row of Array.isArray(input.benefits) ? input.benefits : []) {
    if (!isUuid(row?.benefit_id)) return { error: "ກະລຸນາເລືອກຜົນປະໂຫຍດ" };
    if (!isAmount(row.amount) || row.amount <= 0) return { error: "ກະລຸນາປ້ອນຈຳນວນຂອງຜົນປະໂຫຍດ" };
    if (benefits.some((item) => item.benefit_id === row.benefit_id)) return { error: "ເລືອກຜົນປະໂຫຍດຊ້ຳກັນ" };
    benefits.push({ benefit_id: row.benefit_id, amount: row.amount });
  }

  const employee: EmployeeFields = {
    employee_code, full_name, phone, start_date, end_date, birth_date, email,
    document_type: document_number ? document_type : null, document_number,
    address: optional(input.address), note: optional(input.note),
    department_id: input.department_id, job_title: optional(input.job_title),
    base_salary: input.base_salary, overtime_rate: input.overtime_rate, pay_method: input.pay_method,
    bank_name: optional(input.bank_name), bank_account_name: optional(input.bank_account_name),
    bank_account_number: optional(input.bank_account_number), is_active: input.is_active !== false,
  };
  if (Object.values(employee).some((value) => typeof value === "string" && value.length > 1000)) return { error: "ຂໍ້ຄວາມຍາວເກີນໄປ" };
  return { value: { employee, benefits } };
}

/** True for a record copied from the old payroll that still needs required details. */
export const isIncomplete = (employee: EmployeeFields) =>
  !employee.phone || !employee.start_date || !employee.department_id || !employee.pay_method;

/** The next free code after the highest number of the most used prefix (PT02 -> PT03). */
export function nextEmployeeCode(codes: readonly string[]) {
  const groups = new Map<string, { count: number; max: number; width: number }>();
  for (const code of codes) {
    const match = /^(.*?)(\d{1,9})$/.exec(code.trim());
    if (!match) continue;
    const group = groups.get(match[1]) ?? { count: 0, max: 0, width: 0 };
    groups.set(match[1], { count: group.count + 1, max: Math.max(group.max, Number(match[2])), width: Math.max(group.width, match[2].length) });
  }
  const [best] = [...groups].sort((a, b) => b[1].count - a[1].count);
  return best ? `${best[0]}${String(best[1].max + 1).padStart(best[1].width, "0")}` : "001";
}

export function personnelError(message: string | undefined) {
  const value = message || "";
  if (/hr_employee_not_found/.test(value)) return "ບໍ່ພົບພະນັກງານນີ້";
  const names = /hr_(already_paid|negative_net):(.+)/.exec(value);
  if (names) return names[1] === "already_paid" ? `ຈ່າຍເງິນເດືອນເດືອນນີ້ແລ້ວ: ${names[2]}` : `ຍອດຫັກຫຼາຍກວ່າລາຍຮັບ: ${names[2]}`;
  if (/hr_pay_lines_once_a_month_idx/.test(value)) return "ມີພະນັກງານທີ່ຈ່າຍເງິນເດືອນເດືອນນີ້ແລ້ວ";
  if (/hr_no_pay_method/.test(value)) return "ກະລຸນາເລືອກວິທີຊຳລະໃຫ້ຄົບທຸກຄົນ";
  if (/hr_slip_not_found/.test(value)) return "ບໍ່ພົບໃບຈ່າຍນີ້";
  if (/hr_slip_not_draft/.test(value)) return "ໃບຈ່າຍນີ້ຈ່າຍ ຫຼື ຍົກເລີກແລ້ວ ແກ້ໄຂບໍ່ໄດ້";
  if (/hr_slip_changed/.test(value)) return "ມີຄົນແກ້ໄຂໃບຈ່າຍນີ້ກ່ອນໜ້າ ກະລຸນາໂຫຼດໜ້າໃໝ່";
  if (/hr_already_cancelled/.test(value)) return "ລາຍການນີ້ຍົກເລີກແລ້ວ";
  if (/hr_slip_bad_lines/.test(value)) return "ຂໍ້ມູນພະນັກງານ ຫຼື ຜົນປະໂຫຍດບໍ່ຖືກຕ້ອງ";
  if (/duplicate key/.test(value)) return /name_idx/.test(value) ? "ຊື່ນີ້ມີແລ້ວ" : "ລະຫັດນີ້ມີແລ້ວ";
  if (/hr_(pay_|payroll_|save_pay|cancel_pay)/.test(value) && /does not exist|Could not find/.test(value)) {
    return `ກະລຸນາລັນ ${PAY_SLIPS_MIGRATION} ໃນ Supabase SQL Editor ກ່ອນ`;
  }
  if (/(hr_|Bucket not found|schema cache)/.test(value) && /does not exist|Could not find|not found/.test(value)) {
    return `ກະລຸນາລັນ ${PERSONNEL_MIGRATION} ໃນ Supabase SQL Editor ກ່ອນ`;
  }
  return value || "ເກີດຂໍ້ຜິດພາດ";
}
