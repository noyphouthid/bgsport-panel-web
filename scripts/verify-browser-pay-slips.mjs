// Local browser verification with a mocked backend; nothing reaches Supabase.
// node scripts/verify-browser-pay-slips.mjs /path/to/playwright/test.mjs [screenshot folder]
import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { unzipSync } from "fflate";
const { chromium, expect } = await import(process.argv[2] || "playwright/test");
process.loadEnvFile(new URL("../.env.local", import.meta.url));
const shots = process.argv[3];
const backend = new URL(process.env.NEXT_PUBLIC_SUPABASE_URL);
const base = process.env.TEST_BASE_URL || "http://localhost:3000";
const user = { id: "00000000-0000-4000-8000-000000000001", email: "qa@example.invalid", aud: "authenticated", role: "authenticated", app_metadata: {}, user_metadata: {} };
const session = { access_token: "qa-token", refresh_token: "qa-refresh", expires_at: Math.floor(Date.now() / 1000) + 86400, token_type: "bearer", user };
const uuid = (n) => `11111111-1111-4111-8111-${String(n).padStart(12, "0")}`;
const NOW = "2026-12-30T05:00:00Z";
const departments = [{ id: uuid(1), code: "DS", name: "ອອກແບບ", is_active: true }, { id: uuid(2), code: "PT", name: "ວາງຜະລິດ", is_active: true }];
const benefits = [{ id: uuid(11), code: "BO", name: "ເປີເຊັນຂາຍ", kind: "add", is_taxable: true, is_active: true }, { id: uuid(12), code: "HO", name: "ຫັກລາຂາດ", kind: "deduct", is_taxable: true, is_active: true }];
const person = (n, code, name, dept, over = {}) => ({ id: uuid(n), employee_code: code, full_name: name, department_id: uuid(dept), job_title: "ກຣາຟິກ", start_date: "2026-01-05", end_date: null, base_salary: 5000000, overtime_rate: 30000, pay_method: "transfer", bank_name: "BCEL", is_active: true, benefits: [], ...over });
const employees = [
  person(21, "PT01", "ແກະນ້ອຍ", 2, { pay_method: "cash", bank_name: null, base_salary: 4700000 }), person(22, "PT02", "ແກະໃຫຍ່", 2),
  person(23, "DS01", "ຄຳພອນ", 1, { benefits: [{ benefit_id: uuid(11), amount: 800000 }] }), person(24, "DS02", "ມະນີ", 1, { pay_method: null }), person(25, "DS03", "ອອກແລ້ວ", 1, { is_active: false }),
];
const line = (n, employee, over = {}) => ({ id: uuid(n), employee_id: employee.id, employee_code: employee.employee_code, full_name: employee.full_name, department_id: employee.department_id, department_name: departments.find((row) => row.id === employee.department_id).name, job_title: employee.job_title, note: null, base_salary: employee.base_salary, overtime_hours: 0, overtime_rate: 0, overtime_pay: 0, items: [], social_security: 0, tax: 0, gross: employee.base_salary, deduction: 0, net: employee.base_salary, pay_method: employee.pay_method, bank_name: employee.bank_name, cancelled_at: null, cancelled_by_name: null, cancel_reason: null, ...over });
const slip = (n, no, status, lines, over = {}) => ({ id: uuid(n), pr_no: no, status, month_key: "2026-12", department_id: null, pay_date: "2026-12-29", due_date: "2026-12-29", period_start: "2026-12-01", period_end: "2026-12-31", title: "ເງິນເດືອນ ເດືອນ 12", tags: [], note: null, version: 1, cancelled_at: null, cancelled_by_name: null, cancel_reason: null, lines, ...over });
const slips = [
  slip(43, "PR00003", "cancelled", [line(53, employees[1], { cancelled_at: "2026-12-29T03:00:00Z", cancelled_by_name: "QA", cancel_reason: "ຍອດຜິດ" })], { cancelled_at: "2026-12-29T03:00:00Z", cancelled_by_name: "QA", cancel_reason: "ຍອດຜິດ" }),
  slip(41, "PR00001", "paid", [line(51, employees[0], { items: [{ benefit_id: uuid(11), code: "BO", name: "ເປີເຊັນຂາຍ", kind: "add", amount: 500000 }, { benefit_id: uuid(12), code: "HO", name: "ຫັກລາຂາດ", kind: "deduct", amount: 200000 }], gross: 5200000, deduction: 200000, net: 5000000 })]),
  { ...slip(0, "-", "paid", [line(0, employees[0], { id: "old:2026-11:x", pay_method: null, pay_date: "2026-12-02", gross: 4700000, net: 4700000 })]), id: "old:2026-11", month_key: "2026-11", period_start: "2026-11-01", period_end: "2026-11-30", title: "ເງິນເດືອນ ເດືອນ 11 / 2026", old: true },
];
const writes = [];
let profile = { ...user, auth_user_id: user.id, full_name: "QA", role: "superadmin", is_active: true, permission_settings: {} };
const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROME_PATH || "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" });
try {
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
  context.setDefaultTimeout(10000);
  await context.clock.setFixedTime(new Date(NOW));
  await context.addInitScript(({ key, session }) => localStorage.setItem(key, JSON.stringify(session)), { key: `sb-${backend.hostname.split(".")[0]}-auth-token`, session: { ...session, expires_at: Math.max(session.expires_at, Date.parse(NOW) / 1000 + 86400) } });
  await context.route(`${backend.origin}/**`, (route) => {
    const request = route.request(), url = new URL(request.url());
    if (url.pathname.includes("/auth/v1/user")) return route.fulfill({ json: user });
    const isUser = url.pathname.endsWith("/users");
    const single = (request.headers().accept || "").includes("vnd.pgrst.object");
    return route.fulfill({ json: isUser ? (single ? profile : [profile]) : single ? null : [] });
  });
  await context.route("**/api/**", (route) => {
    const request = route.request(), url = new URL(request.url());
    if (url.pathname === "/api/personnel/summary") {
      const month = url.searchParams.get("month");
      const row = (month_key, department, net, over = {}) => ({ month_key, department, count: 2, base: net, added: 0, deduction: 0, net, cash: 0, transfer: net, unknown: 0, draft: 0, ...over });
      const rows = [row("2026-10", "ອອກແບບ", 9000000, { unknown: 9000000, transfer: 0 }), row("2026-11", "ວາງຜະລິດ", 12000000), row("2026-12", "ອອກແບບ", 9800000), row("2026-12", "ວາງຜະລິດ", 12400000, { cash: 12400000, transfer: 0, draft: 7800000 })];
      return route.fulfill({ json: { month, rows: rows.filter((item) => item.month_key <= month) } });
    }
    if (url.pathname !== "/api/personnel/payroll") return route.fulfill({ json: { counts: {} } });
    if (request.method() !== "GET") {
      writes.push({ method: request.method(), body: request.postDataJSON() });
      return route.fulfill({ json: { id: uuid(60), ok: true } });
    }
    const year = url.searchParams.get("year") || "2026";
    return route.fulfill({ json: { year, slips: year === "2026" ? slips : [], employees, departments, benefits, nextNo: "PR00004" } });
  });
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (error) => { errors.push(String(error)); console.error("page error:", page.url(), String(error).slice(0, 300)); });
  page.on("dialog", (dialog) => dialog.accept());
  const shot = async (name) => { if (shots) await page.screenshot({ path: `${shots}/${name}.png`, fullPage: true }); };
  const heading = (name) => expect(page.getByRole("heading", { level: 1, name, exact: true })).toBeVisible({ timeout: 60000 });

  // Statement
  await page.goto(`${base}/personnel/payroll`);
  await heading("ເງິນເດືອນ");
  await expect(page.getByRole("heading", { name: "Statement · ວາງຜະລິດ" })).toBeVisible();
  await expect(page.getByText("5,000,000 ກີບ")).toBeVisible();
  await expect(page.getByRole("heading", { name: "ລາຍການທີ່ຍົກເລີກ" })).toBeVisible();
  await shot("payroll-statement");
  for (const [name, file] of [["Excel", "payroll-2026-12.xlsx"], ["PDF", "payroll-2026-12.pdf"]]) {
    const download = page.waitForEvent("download", { timeout: 30000 });
    await page.getByRole("button", { name, exact: true }).click();
    assert.equal((await download).suggestedFilename(), file);
    if (shots) await (await download).saveAs(`${shots}/${file}`);
  }
  await page.getByRole("combobox", { name: "ເດືອນ", exact: true }).selectOption("2026-11");
  await expect(page.getByText("ບໍ່ລະບຸວິທີ (ລະບົບເກົ່າ)")).toBeVisible();
  await expect(page.getByRole("button", { name: /^ຍົກເລີກ/ })).toHaveCount(0);
  await page.getByRole("combobox", { name: "ເດືອນ", exact: true }).selectOption("2027-01");
  await expect(page.getByText("ເດືອນນີ້ຍັງບໍ່ມີໃບຈ່າຍ")).toBeVisible();
  await page.getByRole("combobox", { name: "ເດືອນ", exact: true }).selectOption("2026-12");

  // Payslip: income to date is held at 0, and it prints on one A5 landscape page.
  await page.getByRole("button", { name: "ເບິ່ງໃບຈ່າຍ ແກະນ້ອຍ" }).click();
  const paper = page.locator("[data-payslip]");
  for (const value of ["PR00001", "5,000,000 ກີບ", "29/12/2026"]) await expect(paper).toContainText(value);
  await expect(paper.locator("table").last().locator("tbody td")).toHaveText(["0", "0", "0", "200,000", ""]);
  assert.ok(await paper.evaluate((node) => node.scrollHeight <= node.clientHeight), "the slip fits its page");
  if (shots) await paper.screenshot({ path: `${shots}/payslip.png` });
  const pdf = await page.pdf({ preferCSSPageSize: true, printBackground: true, ...(shots ? { path: `${shots}/payslip.pdf` } : {}) });
  const boxes = [...pdf.toString("latin1").matchAll(/\/MediaBox\s*\[\s*0 0 ([\d.]+) ([\d.]+)/g)].map((match) => [Number(match[1]), Number(match[2])]);
  assert.equal(boxes.length, 1, "one page");
  assert.ok(Math.abs(boxes[0][0] - 595) < 2 && Math.abs(boxes[0][1] - 420) < 2, `A5 landscape: ${boxes[0]}`);
  await page.getByRole("button", { name: "ປິດ", exact: true }).click();

  // Payslip files: one per employee, and every employee in one ZIP
  const fetchFile = async (name) => {
    const download = page.waitForEvent("download", { timeout: 30000 });
    await page.getByRole("button", { name, exact: true }).click();
    const file = await download;
    return { name: file.suggestedFilename(), bytes: new Uint8Array(readFileSync(await file.path())) };
  };
  const checkFile = (name, bytes) => {
    if (shots) writeFileSync(`${shots}/${name}`, bytes);
    if (name.endsWith(".jpg")) return assert.deepEqual([...bytes.slice(0, 3)], [0xff, 0xd8, 0xff]);
    const text = Buffer.from(bytes).toString("latin1");
    const pages = [...text.matchAll(/\/MediaBox\s*\[\s*0 0 ([\d.]+) ([\d.]+)/g)];
    assert.equal(pages.length, 1, "one payslip per PDF");
    assert.ok(Math.abs(pages[0][1] - 595) < 2 && Math.abs(pages[0][2] - 420) < 2, "A5 landscape");
  };
  const original = [...slips[1].lines];
  slips[1].lines.push(line(54, employees[2], { items: [{ benefit_id: uuid(11), code: "BO", name: "ເປີເຊັນຂາຍ", kind: "add", amount: 800000 }], gross: 5800000, net: 5800000 }), line(55, employees[2], { gross: 5000000 }));
  await page.reload();
  // A stylesheet from another origin, as browser extensions add, must not raise an error.
  await context.route("https://other-origin.invalid/**", (route) => route.fulfill({ contentType: "text/css", body: ".x{color:red}" }));
  await page.addStyleTag({ url: "https://other-origin.invalid/extension.css" });
  assert.ok(await page.evaluate(() => [...document.styleSheets].some((sheet) => { try { return !sheet.cssRules; } catch { return true; } })), "the stylesheet is unreadable");
  const consoleErrors = [];
  const onConsole = (message) => { if (message.type() === "error") consoleErrors.push(message.text()); };
  page.on("console", onConsole);
  for (const [format, ext] of [["JPG", "jpg"], ["PDF", "pdf"]]) {
    const one = await fetchFile(`ດາວໂຫຼດ ${format} ແກະນ້ອຍ`);
    assert.equal(one.name, `PR00001_PT01_ແກະນ້ອຍ.${ext}`);
    checkFile(one.name, one.bytes);
    const zip = await fetchFile(`ໃບຈ່າຍ ${format} ທັງໝົດ (3)`);
    assert.equal(zip.name, `payslips-2026-12-${ext}.zip`);
    const files = unzipSync(zip.bytes);
    assert.deepEqual(Object.keys(files).sort(), [`PR00001_DS01_ຄຳພອນ-2.${ext}`, `PR00001_DS01_ຄຳພອນ.${ext}`, `PR00001_PT01_ແກະນ້ອຍ.${ext}`]);
    for (const [name, bytes] of Object.entries(files)) checkFile(name, bytes);
  }
  page.off("console", onConsole);
  assert.deepEqual(consoleErrors, []);
  await shot("payroll-downloads");
  await page.getByRole("combobox", { name: "ພະແນກ", exact: true }).selectOption("ວາງຜະລິດ");
  await expect(page.getByRole("button", { name: "ໃບຈ່າຍ JPG ທັງໝົດ (1)" })).toBeVisible();
  assert.equal(writes.length, 0, "downloading changes nothing");
  slips[1].lines = original;
  await page.reload();

  // Cancel one employee, then a whole slip
  await page.getByRole("button", { name: "ຍົກເລີກ ແກະນ້ອຍ" }).click();
  await expect(page.getByRole("button", { name: "ຢືນຢັນຍົກເລີກ" })).toBeDisabled();
  await page.getByLabel(/^ເຫດຜົນ/).fill("ຜິດຄົນ");
  await shot("payroll-cancel");
  await page.getByRole("button", { name: "ຢືນຢັນຍົກເລີກ" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  assert.deepEqual(writes.pop(), { method: "PATCH", body: { slipId: uuid(41), lineId: uuid(51), reason: "ຜິດຄົນ" } });
  await page.getByRole("button", { name: "ຍົກເລີກ PR00001" }).click();
  await page.getByLabel(/^ເຫດຜົນ/).fill("x");
  await page.getByRole("button", { name: "ຢືນຢັນຍົກເລີກ" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  assert.equal(writes.pop().body.lineId, null);

  // Pay form: unpaid active employees are filled in, the paid one is not offered
  await page.getByRole("link", { name: "ສ້າງໃບຈ່າຍ" }).click();
  await heading("ສ້າງໃບຈ່າຍເງິນເດືອນ");
  await expect(page.getByText("PR00004")).toBeVisible();
  const people = page.getByRole("combobox", { name: "ພະນັກງານ", exact: true });
  await expect(people).toHaveCount(3);
  await expect(people.first().locator("option", { hasText: "ແກະນ້ອຍ" })).toHaveCount(0);
  await page.getByLabel(/^ວັນທີສິ້ນສຸດ/).fill("2026-11-30");
  await expect(page.getByLabel(/^ຫົວຂໍ້/)).toHaveValue("ເງິນເດືອນ ເດືອນ 11 / 2026");
  await page.getByLabel(/^ວັນທີສິ້ນສຸດ/).fill("2026-12-31");
  await page.getByRole("combobox", { name: "ພະແນກ", exact: true }).first().selectOption(uuid(1));
  await expect(people).toHaveCount(2);
  const design = page.getByRole("group", { name: "ຄຳພອນ" });
  await design.getByLabel("ຊົ່ວໂມງ OT").fill("10");
  await design.getByRole("button", { name: "ເພີ່ມຜົນປະໂຫຍດໃໝ່" }).click();
  await design.getByLabel("ຜົນປະໂຫຍດ", { exact: true }).nth(1).selectOption(uuid(12));
  await design.getByLabel("ຈຳນວນຜົນປະໂຫຍດ").nth(1).fill("100000");
  await expect(page.locator("[data-grand-total]")).toHaveText("11,000,000 ກີບ");
  await page.getByLabel("ແທັກ").fill("ທ້າຍປີ");
  await page.getByLabel("ແທັກ").press("Enter");
  await shot("payroll-form");
  await design.getByRole("button", { name: "ເບິ່ງໃບຈ່າຍ" }).click();
  for (const value of ["PR00004 (ຮ່າງ)", "OT 10 ຊມ. × 30,000", "ຫັກລາຂາດ", "6,000,000 ກີບ"]) await expect(paper).toContainText(value);
  if (shots) await paper.screenshot({ path: `${shots}/payslip-draft.png` });
  await page.getByRole("button", { name: "ປິດ", exact: true }).click();
  await page.getByRole("button", { name: "ຢືນຢັນຈ່າຍ" }).click();
  await expect(page.getByText("ແຖວ 2: ກະລຸນາເລືອກວິທີຊຳລະ")).toBeVisible();
  assert.equal(writes.length, 0);
  await page.getByRole("group", { name: "ມະນີ" }).getByLabel("ວິທີຊຳລະ").selectOption("cash");
  await page.getByRole("button", { name: "ຢືນຢັນຈ່າຍ" }).click();
  await heading("ເງິນເດືອນ");
  const { body } = writes.pop();
  assert.equal(body.confirm, true);
  assert.deepEqual([body.period_start, body.period_end, body.department_id, body.tags], ["2026-12-01", "2026-12-31", uuid(1), ["ທ້າຍປີ"]]);
  assert.deepEqual(body.lines.map((row) => [row.employee_id, row.overtime_hours, row.pay_method, row.items]), [
    [uuid(23), 10, "transfer", [{ benefit_id: uuid(11), amount: 800000 }, { benefit_id: uuid(12), amount: 100000 }]], [uuid(24), 0, "cash", []]]);

  // A paid slip is read-only
  await page.goto(`${base}/personnel/payroll/${uuid(41)}`);
  await heading("ໃບຈ່າຍເງິນເດືອນ");
  await expect(page.getByText("ຈ່າຍແລ້ວ ຍອດຖືກລັອກ")).toBeVisible();
  await expect(page.getByRole("button", { name: "ຢືນຢັນຈ່າຍ" })).toHaveCount(0);
  await expect(page.getByLabel(/^ຫົວຂໍ້/)).toBeDisabled();

  // Summary: totals, six months and departments
  await page.goto(`${base}/personnel/summary`);
  await heading("ສະຫຼຸບເງິນເດືອນ");
  for (const value of ["22,200,000 ກີບ", "43,200,000", "ຍັງມີຮ່າງ 7,800,000"]) await expect(page.getByText(value, { exact: true })).toBeVisible();
  await expect(page.locator("tbody tr")).toHaveCount(3);
  await shot("payroll-summary");
  for (const [name, file] of [["Excel", "payroll-summary-2026-12.xlsx"], ["PDF", "payroll-summary-2026-12.pdf"]]) {
    const download = page.waitForEvent("download", { timeout: 30000 });
    await page.getByRole("button", { name, exact: true }).click();
    assert.equal((await download).suggestedFilename(), file);
  }
  await page.getByRole("combobox", { name: "ພະແນກ", exact: true }).selectOption("ອອກແບບ");
  await expect(page.getByText("9,800,000 ກີບ", { exact: true })).toBeVisible();
  await page.getByRole("combobox", { name: "ເດືອນ", exact: true }).selectOption("09");
  await expect(page.getByText("ເດືອນນີ້ຍັງບໍ່ມີການຈ່າຍ")).toBeVisible();

  // The old pages are gone from the menu and their links lead here
  for (const [old, next] of [["/payroll", "/personnel/payroll"], ["/payroll/monthly-close", "/personnel/payroll"], ["/reports/payroll", "/personnel/summary"]]) {
    await page.goto(base + old);
    assert.equal(new URL(page.url()).pathname, next);
    await expect(page.locator(`a[href="${old}"]`)).toHaveCount(0);
  }

  await page.setViewportSize({ width: 390, height: 844 });
  for (const [path, title] of [["payroll/new", "ສ້າງໃບຈ່າຍເງິນເດືອນ"], ["payroll", "ເງິນເດືອນ"], ["summary", "ສະຫຼຸບເງິນເດືອນ"]]) {
    await page.goto(`${base}/personnel/${path}`);
    await heading(title);
    await page.waitForTimeout(300);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `no sideways scrolling on a phone: ${path}`);
    await shot(`payroll-phone-${path.replace("/", "-")}`);
  }

  await page.setViewportSize({ width: 1440, height: 1000 });
  profile = { ...profile, role: "accountant" };
  await page.goto(`${base}/personnel/payroll`);
  await page.waitForURL((url) => !url.pathname.startsWith("/personnel"), { timeout: 30000 });
  assert.deepEqual(errors, []);
  console.log("Pay slip pages verified");
} finally {
  await browser.close();
}
