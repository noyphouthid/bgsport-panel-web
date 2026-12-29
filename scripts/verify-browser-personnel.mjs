// Local browser verification with a mocked backend; nothing reaches Supabase.
// node scripts/verify-browser-personnel.mjs /path/to/playwright/test.mjs [screenshot folder]
import assert from "node:assert/strict";
const { chromium, expect } = await import(process.argv[2] || "playwright/test");
process.loadEnvFile(new URL("../.env.local", import.meta.url));
const shots = process.argv[3];
const backend = new URL(process.env.NEXT_PUBLIC_SUPABASE_URL);
const base = process.env.TEST_BASE_URL || "http://localhost:3000";
const user = { id: "00000000-0000-4000-8000-000000000001", email: "qa@example.invalid", aud: "authenticated", role: "authenticated", app_metadata: {}, user_metadata: {} };
const session = { access_token: "qa-token", refresh_token: "qa-refresh", expires_at: Math.floor(Date.now() / 1000) + 86400, token_type: "bearer", user };
const uuid = (n) => `11111111-1111-4111-8111-${String(n).padStart(12, "0")}`;
const departments = [{ id: uuid(1), code: "DS", name: "ອອກແບບ", is_active: true, employee_count: 1 }, { id: uuid(2), code: "PT", name: "ວາງຜະລິດ", is_active: true, employee_count: 1 }, { id: uuid(3), code: "OLD", name: "ປິດແລ້ວ", is_active: false, employee_count: 0 }];
const benefits = [{ id: uuid(11), code: "BO", name: "ເປີເຊັນຂາຍ", kind: "add", is_taxable: true, is_active: true }, { id: uuid(12), code: "HO", name: "ຫັກລາຂາດ", kind: "deduct", is_taxable: true, is_active: true }];
const empty = { birth_date: null, phone: null, email: null, document_type: null, document_number: null, address: null, note: null, job_title: null, start_date: null, end_date: null, overtime_rate: 0, pay_method: null, bank_name: null, bank_account_name: null, bank_account_number: null, is_active: true, benefits: [], files: [] };
const employees = [
  { ...empty, id: uuid(21), employee_code: "PT01", full_name: "ແກະນ້ອຍ", department_id: uuid(2), base_salary: 4700000 },
  { ...empty, id: uuid(22), employee_code: "DS01", full_name: "ຄຳພອນ", phone: "020", start_date: "2026-01-05", department_id: uuid(1), job_title: "ກຣາຟິກ", base_salary: 5000000, pay_method: "transfer", bank_name: "BCEL", benefits: [{ benefit_id: uuid(11), amount: 300000 }], files: [{ id: uuid(31), file_name: "passport.pdf", size_bytes: 100 }] },
];
const writes = [];
let profile = { ...user, auth_user_id: user.id, full_name: "QA", role: "superadmin", is_active: true, permission_settings: {} };
let uploadFails = false;
const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROME_PATH || "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" });
try {
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
  await context.addInitScript(({ key, session }) => localStorage.setItem(key, JSON.stringify(session)), { key: `sb-${backend.hostname.split(".")[0]}-auth-token`, session });
  await context.route(`${backend.origin}/**`, (route) => {
    const request = route.request(), url = new URL(request.url());
    if (url.pathname.includes("/auth/v1/user")) return route.fulfill({ json: user });
    const isUser = url.pathname.endsWith("/users");
    const single = (request.headers().accept || "").includes("vnd.pgrst.object");
    return route.fulfill({ json: isUser ? (single ? profile : [profile]) : single ? null : [] });
  });
  await context.route("**/api/**", (route) => {
    const request = route.request(), url = new URL(request.url()), method = request.method();
    if (!url.pathname.startsWith("/api/personnel/")) return route.fulfill({ json: { counts: {} } });
    const name = url.pathname.split("/").pop();
    if (method !== "GET") {
      if (name === "employee-files") {
        writes.push({ name, method });
        return uploadFails ? route.fulfill({ status: 500, json: { error: "upload failed" } }) : route.fulfill({ json: { file: { id: uuid(99), file_name: "id.png", size_bytes: 3 } } });
      }
      writes.push({ name, method, body: request.postDataJSON() });
      return route.fulfill({ json: { id: request.postDataJSON().id ?? uuid(50) } });
    }
    return route.fulfill({ json: { departments, benefits, employees } });
  });
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (error) => errors.push(String(error)));
  const shot = async (name) => { if (shots) await page.screenshot({ path: `${shots}/${name}.png`, fullPage: true }); };
  const heading = (name) => expect(page.getByRole("heading", { level: 1, name, exact: true })).toBeVisible({ timeout: 60000 });

  await page.goto(`${base}/personnel/departments`);
  await heading("ພະແນກ");
  await expect(page.getByRole("cell", { name: "ວາງຜະລິດ", exact: true })).toBeVisible();
  await expect(page.getByRole("cell", { name: "ປິດແລ້ວ", exact: true })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "ບຸກຄະລາກອນ" })).toHaveAttribute("aria-expanded", "true");
  await shot("departments");
  await page.getByRole("link", { name: "ເພີ່ມພະແນກ" }).click();
  await heading("ພະແນກໃໝ່");
  await page.getByRole("button", { name: "ບັນທຶກ" }).click();
  assert.equal(writes.length, 0, "an empty form is not sent");
  await page.getByLabel(/^ລະຫັດ/).fill("SL");
  await page.getByLabel(/^ຊື່/).fill("ຂາຍ");
  await shot("department-form");
  await page.getByRole("button", { name: "ບັນທຶກ" }).click();
  await heading("ພະແນກ");
  assert.deepEqual(writes.pop(), { name: "departments", method: "POST", body: { code: "SL", name: "ຂາຍ", is_active: true } });

  await page.goto(`${base}/personnel/benefits`);
  await heading("ຜົນປະໂຫຍດ");
  await shot("benefits");
  await page.getByRole("link", { name: "ແກ້ໄຂ ຫັກລາຂາດ" }).click();
  await heading("ແກ້ໄຂຜົນປະໂຫຍດ");
  await expect(page.getByRole("button", { name: "ຫັກ", exact: true })).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("button", { name: "ບໍ່ຄິດໄລ່" }).click();
  await shot("benefit-form");
  await page.getByRole("button", { name: "ບັນທຶກ" }).click();
  await heading("ຜົນປະໂຫຍດ");
  assert.equal(writes.pop().body.is_taxable, false);

  await page.goto(`${base}/personnel/employees`);
  await heading("ພະນັກງານ");
  await expect(page.getByText("ມີ 1 ຄົນທີ່ຂໍ້ມູນຍັງບໍ່ຄົບ")).toBeVisible();
  await shot("employees");
  await page.getByLabel("ພະແນກ").selectOption(uuid(1));
  await expect(page.locator("tbody tr")).toHaveCount(1);
  await page.getByRole("link", { name: "ເພີ່ມພະນັກງານ" }).click();
  await heading("ພະນັກງານໃໝ່");
  await page.getByLabel(/^ຊື່ ແລະ ນາມສະກຸນ/).fill("ສົມໃຈ");
  await page.getByLabel(/^ໂທລະສັບ/).fill("020 5555");
  await page.getByRole("button", { name: "Passport" }).click();
  await page.getByLabel("ເລກທີ Passport").fill("P123");
  await page.getByLabel(/^ວັນທີເຂົ້າເຮັດວຽກ/).fill("2026-12-01");
  const department = page.getByLabel(/^ພະແນກ/);
  await expect(department.locator("option", { hasText: "ປິດແລ້ວ" })).toHaveCount(0);
  await department.selectOption(uuid(2));
  await page.getByLabel(/^ເງິນເດືອນພື້ນຖານ/).fill("3500000");
  await page.getByRole("button", { name: "ເພີ່ມຜົນປະໂຫຍດ" }).click();
  await page.getByLabel("ຜົນປະໂຫຍດ", { exact: true }).selectOption(uuid(11));
  await page.getByLabel("ຈຳນວນ (ກີບ)").fill("800000");
  await page.locator("input[type=file]").setInputFiles({ name: "id.png", mimeType: "image/png", buffer: Buffer.from("png") });
  await expect(page.getByLabel(/^ເງິນເດືອນພື້ນຖານ/)).toHaveValue("3,500,000");
  await shot("employee-form");
  uploadFails = true;
  await page.getByRole("button", { name: "ບັນທຶກ" }).click();
  await expect(page.getByText("upload failed")).toBeVisible();
  uploadFails = false;
  await page.getByRole("button", { name: "ບັນທຶກ" }).click();
  await heading("ພະນັກງານ");
  assert.deepEqual(writes.map((row) => `${row.method} ${row.name}`), ["POST employees", "POST employee-files", "PATCH employees", "POST employee-files"], "a retry updates the stored employee");
  const { body } = writes[0];
  assert.equal(body.document_type, "passport");
  assert.equal(body.base_salary, 3500000);
  assert.deepEqual(body.benefits, [{ benefit_id: uuid(11), amount: 800000 }]);
  assert.equal(writes[2].body.id, uuid(50));

  await page.goto(`${base}/personnel/employees/${uuid(22)}`);
  await heading("ແກ້ໄຂພະນັກງານ");
  await expect(page.getByRole("button", { name: "passport.pdf", exact: true })).toBeVisible();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(500);
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), "no sideways scrolling on a phone");
  await shot("employee-phone");
  for (const name of ["departments", "benefits", "employees"]) {
    await page.goto(`${base}/personnel/${name}`);
    await expect(page.locator("tbody tr").first()).toBeVisible();
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `no sideways scrolling on a phone: ${name}`);
  }

  await page.setViewportSize({ width: 1440, height: 1000 });
  profile = { ...profile, role: "accountant" };
  await page.goto(`${base}/personnel/employees`);
  await page.waitForURL((url) => !url.pathname.startsWith("/personnel"), { timeout: 30000 });
  profile = { ...profile, permission_settings: { access: { "/personnel/employees": "allow" } } };
  await page.goto(`${base}/personnel/employees`);
  await heading("ພະນັກງານ");
  await expect(page.locator('a[href="/personnel/departments"]')).toHaveCount(0);
  assert.deepEqual(errors, []);
  console.log("Personnel pages verified");
} finally {
  await browser.close();
}
