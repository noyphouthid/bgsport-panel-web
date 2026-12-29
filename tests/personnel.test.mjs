import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import ts from "typescript";
import { isIncomplete, nextEmployeeCode, personnelError, validateBenefit, validateDepartment, validateEmployee } from "../lib/personnel.ts";

function loadTs(path, dependencies = {}) {
  const { outputText } = ts.transpileModule(readFileSync(new URL(path, import.meta.url), "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  });
  const compiled = { exports: {} };
  new Function("require", "module", "exports", outputText)((name) => dependencies[name], compiled, compiled.exports);
  return compiled.exports;
}
const permissions = loadTs("../lib/user-permissions.ts", { "@/lib/app-navigation": loadTs("../lib/app-navigation.ts") });
const { canAccessPath } = loadTs("../lib/access-control.ts", { "@/lib/user-permissions": permissions });

const UUID = "11111111-1111-4111-8111-111111111111";
const employee = {
  employee_code: " PT03 ", full_name: "Test", phone: "020", start_date: "2026-12-01", department_id: UUID,
  base_salary: 4500000, overtime_rate: 21635, pay_method: "cash", document_type: "passport", document_number: "P1",
  benefits: [{ benefit_id: UUID, amount: 300000 }],
};

test("personnel pages open for superadmins and only for accountants who were granted them", () => {
  const grant = { access: { "/personnel/employees": "allow" } };
  assert.equal(canAccessPath("/personnel/employees", "superadmin"), true);
  assert.equal(canAccessPath("/personnel/employees", "accountant"), false);
  assert.equal(canAccessPath("/personnel/employees", "accountant", grant), true);
  assert.equal(canAccessPath(`/personnel/employees/${UUID}`, "accountant", grant), true);
  assert.equal(canAccessPath("/personnel/departments", "accountant", grant), false);
  assert.equal(canAccessPath("/personnel", "accountant", grant), false);
  const summaryOnly = { access: { "/personnel/summary": "allow" } };
  assert.equal(canAccessPath("/personnel/summary", "accountant", summaryOnly), true);
  assert.equal(canAccessPath("/personnel/payroll", "accountant", summaryOnly), false);
  for (const role of ["admin", "manager", "staff", "graphic", "production", "agent"]) {
    assert.equal(canAccessPath("/personnel/employees", role, grant), false, role);
  }
});

test("a complete employee is accepted and trimmed", () => {
  const checked = validateEmployee(employee);
  assert.equal(checked.value.employee.employee_code, "PT03");
  assert.equal(checked.value.employee.document_type, "passport");
  assert.deepEqual(checked.value.benefits, [{ benefit_id: UUID, amount: 300000 }]);
  assert.equal(isIncomplete(checked.value.employee), false);
});

test("required details, dates, amounts and benefits are checked", () => {
  for (const [name, change] of Object.entries({
    code: { employee_code: " " }, name: { full_name: "" }, phone: { phone: "" }, start: { start_date: null },
    impossibleDate: { start_date: "2026-02-30" }, endBeforeStart: { end_date: "2026-11-30" }, department: { department_id: "" },
    noSalary: { base_salary: 0 }, negative: { overtime_rate: -1 }, decimals: { base_salary: 1.234 }, textAmount: { base_salary: "1" },
    payMethod: { pay_method: null }, email: { email: "x" }, documentType: { document_type: null },
    emptyBenefit: { benefits: [{ benefit_id: "", amount: 1 }] }, zeroBenefit: { benefits: [{ benefit_id: UUID, amount: 0 }] },
    repeated: { benefits: [employee.benefits[0], employee.benefits[0]] },
  })) assert.ok("error" in validateEmployee({ ...employee, ...change }), name);
});

test("departments and benefits need a code, a name and a kind", () => {
  assert.deepEqual(validateDepartment({ code: " PT ", name: " A " }).value, { code: "PT", name: "A", is_active: true });
  assert.ok("error" in validateDepartment({ code: "", name: "A" }));
  assert.ok("error" in validateBenefit({ code: "B", name: "A", kind: "other" }));
  assert.equal(validateBenefit({ code: "B", name: "A", kind: "deduct", is_taxable: false }).value.is_taxable, false);
});

test("the next code follows the most used prefix", () => {
  assert.equal(nextEmployeeCode([]), "001");
  assert.equal(nextEmployeeCode(["001", "002"]), "003");
  assert.equal(nextEmployeeCode(["PT01", "PT09", "SL03", "boss"]), "PT10");
});

test("database errors become readable messages", () => {
  assert.match(personnelError("Could not find the table 'public.hr_employees' in the schema cache"), /20261229_personnel\.sql/);
  assert.equal(personnelError('duplicate key value violates unique constraint "hr_departments_code_key"'), "ລະຫັດນີ້ມີແລ້ວ");
  assert.equal(personnelError('duplicate key value violates unique constraint "hr_departments_name_idx"'), "ຊື່ນີ້ມີແລ້ວ");
});
